// Numbers of the Airbus A320neo (A320-251N, CFM LEAP-1A26): weights, places, aerodynamics, speeds.
// Frame: metres, x right, y up from the axis of the fuselage, z aft from the tip of the nose.
// Published: weights, dimensions, thrust, placard speeds. Estimated, then tuned on the known speeds and attitudes: aerodynamics.
// Characteristic speeds by weight: tables of FlyByWire Simulations' A32NX (NXSpeeds.ts), GPL-3.0.
import { clamp, lerp, DEG } from '../../geo.js';

export const KG = 2.2046226, G0 = 9.80665;
export const S = 122.6, B = 35.8, MAC = 4.19;
export const MASS = { empty: 42600, mtow: 79000, mlw: 67400, mzfw: 64300 };
export const PLACE = { cg: [0, -0.6, 16.45], ac: [0, -0.9, 16.37], eye: [-0.53, 0.86, 2.55], nose: [0, -3.94, 5.07], main: [3.795, -4.05, 17.71], engine: [5.75, -1.75, 13.6], tail: [0, -1.55, 29.3] };
/** Height of the centre of gravity above the ground, at rest, metres */
export const SIT = 3.2;
export const THRUST = 27120;      // pounds, each, at take-off

// ---- aerodynamics. Stations of the slats and flaps lever: 0, 1 (slats alone), 1.5 (1+F), 2, 3, 4 (FULL)
export const CONF = [0, 1, 1.5, 2, 3, 4];
export const SLATS = [0, 18, 18, 22, 22, 27], FLAPS = [0, 0, 10, 15, 20, 35];
const CL0 = [0.18, 0.18, 0.54, 0.74, 0.94, 1.20], SLOPE = [0.095, 0.098, 0.100, 0.100, 0.100, 0.100], CLMAX = [1.38, 2.02, 2.42, 2.54, 2.66, 3.02], DCD = [0, 0.008, 0.020, 0.034, 0.050, 0.092], DCM = [-0.04, -0.03, -0.07, -0.09, -0.12, -0.17];
export const CD0 = 0.0192, KI = [0.038, 0.038, 0.037, 0.036, 0.036, 0.035], CD_GEAR = 0.017, CD_BRAKE = 0.034, CD_GROUND = 0.085;
export const CM_A = -1.1, CM_E = -1.85, CM_S = -3.7, CL_E = 0.45, CL_S = 0.9;      // per radian: incidence, elevators, stabiliser
export const at = (t, c) => { for (let i = 1; i < CONF.length; i++) if (c <= CONF[i]) return lerp(t[i - 1], t[i], clamp((c - CONF[i - 1]) / (CONF[i] - CONF[i - 1]), 0, 1)); return t[t.length - 1]; };
/** Lift coefficient at low speed: a straight line, a rounded top, then the stall */
export function lift(a, i) {
  const m = CLMAX[i], k = 0.34, x = CL0[i] + SLOPE[i] * a, d = x - (m - k); if (d <= 0) return x < -0.9 ? -0.9 + (x + 0.9) * 0.1 : x;
  return d < 2 * k ? m - k + d - d * d / (4 * k) : Math.max(0.55 * m, m - (d - 2 * k) * 0.9);
}
export const MACH = [[0, 1], [0.4, 1.05], [0.6, 1.13], [0.78, 1.25], [0.86, 1.2]], WAVE = [[0, 0], [0.68, 0], [0.74, 0.0006], [0.78, 0.0018], [0.82, 0.006], [0.86, 0.018], [0.95, 0.07]];
export const table = (t, v) => { if (v <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (v <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (v - t[i - 1][0]) / (t[i][0] - t[i - 1][0])); return t[t.length - 1][1]; };
/** Incidence that gives a lift coefficient, in degrees; the lever may be between two stations */
export function incidence(cl, conf, mach = 0) { const k = table(MACH, mach); let a = -6, b = 16; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (at(CONF.map((_, j) => lift(m, j)), conf) * k < cl) a = m; else b = m; } return (a + b) / 2; }
/** Largest incidence the computers allow, and where their protection begins, degrees */
export const alphaMax = (conf) => at(CLMAX.map((m, i) => (m - CL0[i] + 0.02) / SLOPE[i]), conf), alphaProt = (conf) => alphaMax(conf) - lerp(3.2, 2.6, clamp(conf, 0, 1));
/** Settings that hold a steady flight: { alpha, stab (radians), drag (newtons) } */
export function steady({ kg, qbar, mach, conf, gear, gamma = 0 }) {
  const W = kg * G0; let stab = -0.03, a = 3; const q = qbar * S;
  for (let i = 0; i < 8; i++) { a = incidence(W * Math.cos(gamma) / q - CL_S * stab, conf, mach); const arm = (PLACE.cg[2] - PLACE.ac[2]) / MAC; stab = -(CM_A * a * DEG + at(DCM, conf) + arm * (W / q)) / CM_S; }
  const cl = W * Math.cos(gamma) / q, drag = q * (CD0 + at(DCD, conf) + gear * CD_GEAR + at(KI, conf) * cl * cl + table(WAVE, mach)); return { alpha: a, stab, drag };
}
/** The tables, for the file of the flight model */
export const TABLES = { CL0, SLOPE, CLMAX, DCD, DCM };

// ---- engines: share of the take-off thrust left at a speed and a height
export const LAPSE_M = [0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 0.9], LAPSE_H = [0, 5000, 10000, 20000, 30000, 36000, 42000];
const RAM = (m) => 1 - 0.80 * m + 0.52 * m * m;
export const lapse = (m, ft) => { const h = ft * 0.3048, T = h < 11000 ? 288.15 - 0.0065 * h : 216.65, sig = h < 11000 ? (T / 288.15) ** 4.256 : 0.297 * Math.exp(-(h - 11000) / 6342); return RAM(m) * sig ** 0.87; };
/** Fuel burnt by one engine, kg/h, for a net thrust in pounds */
export const burn = (thrust, m, ft) => { const top = THRUST * lapse(m, ft); return top * (0.28 + 0.30 * m) / KG * (0.04 + 0.96 * Math.abs(thrust) / top); };
export const N1 = { idle: 19.5, max: 93.5 }, N2 = { idle: 65, max: 101 };

// ---- limits
export const VMO = 350, MMO = 0.82, VLE = 280, VLO = 250, VLO_UP = 220, VFE = [999, 230, 215, 200, 185, 177];
// ---- characteristic speeds, knots, every five tonnes from 40 to 80
const T = {
  vls: [[159, 168, 177, 186, 192, 198, 206, 212, 220], [125, 132, 138, 144, 151, 156, 162, 169, 173], [114, 121, 127, 133, 138, 144, 149, 154, 160], [110, 119, 125, 131, 137, 142, 145, 149, 154], [116, 116, 123, 129, 134, 140, 145, 150, 155], [116, 116, 116, 119, 124, 129, 134, 139, 143]],
  to: [[159, 168, 177, 186, 192, 198, 206, 212, 220], [125, 132, 138, 144, 151, 156, 162, 169, 173], [105, 111, 116, 122, 127, 132, 137, 141, 147], [101, 108, 114, 119, 125, 130, 132, 136, 140], [101, 106, 112, 116, 122, 127, 132, 136, 140], [116, 116, 116, 119, 124, 129, 134, 139, 143]],
  f: [131, 131, 131, 137, 144, 149, 155, 160, 166], s: [152, 161, 169, 178, 186, 193, 200, 207, 214],
};
const by = (t, kg) => { const x = clamp(kg / 5000 - 8, 0, 7.999), i = Math.floor(x); return lerp(t[i], t[i + 1], x - i); };
/** Everything marked on the speed tape. i: index in CONF, low: after take-off, before the slats come in */
export function speeds(kg, i, { takeoff = false, alt = 0 } = {}) { return { vls: by((takeoff ? T.to : T.vls)[i], kg), f: by(T.f, kg), s: by(T.s, kg), gd: kg / 500 + 85 + Math.max(0, (alt - 20000) / 1000), vfe: Math.min(VFE[i]) }; }
/** V1, VR, V2 in configuration 1+F. Estimated from the tables above: no runway analysis */
export function takeoffSpeeds(kg) { const v2 = Math.max(119, Math.round(by(T.to[2], kg) + 11)); return { v1: v2 - 6, vr: v2 - 4, v2 }; }
/** Approach speed: lowest speed plus five knots, more by wind */
export const vapp = (kg, conf = 5, wind = 0) => Math.round(by(T.vls[conf], kg) + clamp(wind / 3, 5, 15));
