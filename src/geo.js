// Local frame: metres east (x), up (y), south (z) of the region's origin. Valid for a region a few hundred km wide.
let LAT0 = 0, LON0 = 0, M_LAT = 111000, M_LON = 111000, VAR = [0, 0, 0];
/** Move the frame to another region (data/<region>/region.json). Everything placed before is then wrong: rebuild it. */
export function setFrame({ origin, variation }) { LAT0 = origin.lat; LON0 = origin.lon; M_LAT = origin.mLat; M_LON = origin.mLon; VAR = variation; }
export const EARTH_R = 6371000;
export const FT = 0.3048, NM = 1852, KT = 0.514444, DEG = Math.PI / 180;
export const toX = (lon) => (lon - LON0) * M_LON;
export const toZ = (lat) => -(lat - LAT0) * M_LAT;
export const toLon = (x) => LON0 + x / M_LON;
export const toLat = (z) => LAT0 - z / M_LAT;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap180 = (d) => ((d + 540) % 360 + 360) % 360 - 180;
export const wrap360 = (d) => (d % 360 + 360) % 360;
/** Deterministic 0..1 value for integer coordinates: scenery is the same for everyone, every time. */
export function hash(a, b, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smallest magnetic variation model that fits a region: value at the origin in 2027, then per degree of longitude and latitude. East is positive. */
export const variation = (lat, lon) => VAR[0] + (lon - LON0) * VAR[1] + (lat - LAT0) * VAR[2];
