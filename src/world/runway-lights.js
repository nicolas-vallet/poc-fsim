// Lights of the runways: where each lamp stands, what it shows and to whom, and how it is drawn.
// What an aerodrome really has is declared in data/<region>/airports.json ; see README, « Balisage lumineux ».
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { toX, toZ, DEG, clamp, smooth } from '../geo.js';

const LAMP_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aCol; attribute vec3 aDir; attribute vec2 aMode; varying vec3 vC; varying vec2 vS; uniform float uPx,uMin,uTime;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.); float far=length(mv.xyz); gl_Position=place(mv,.003+.008*smoothstep(600.,5000.,far));   // pulled nearer, more so far away, where the ground drawn is coarse
  float d=max(length(vRel),1.),a=dot(aDir,-vRel/d);
  float f=dot(aDir,aDir)<.1?1.:aMode.x>.5?smoothstep(-.35,.25,a):smoothstep(.0,.45,a);
  if(aMode.y>.5){float t=fract(uTime*1.25); f*=exp(-t*t*900.);}
  // A real lamp is a point: its light falls with the square of the distance, and the eye, which answers to ratios, sees it fade far more slowly.
  float core=clamp(aCol.a*uPx/d,uMin,26.),s=core*6.; vC=aCol.rgb*f*min(1.,pow(900./d,.8)); vS=vec2(s,core);
  gl_PointSize=s; if(f<.004)gl_Position=vec4(2.,2.,2.,1.);
}`;
const LAMP_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vC; varying vec2 vS; uniform float uLamp,uHalo;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); if(r>1.)discard; float g=exp(-r*40.)+uHalo*exp(-r*6.)*smoothstep(1.,.5,r);
  gl_FragColor=vec4(vC*extinction(uCamAlt,normalize(vRel).y,length(vRel))*g*uLamp,0.); }`;

const WHITE = [1, 0.84, 0.58], YELLOW = [1, 0.5, 0.08], GREEN = [0.06, 1, 0.3], RED = [1, 0.045, 0.02], BLUE = [0.10, 0.22, 1], FLASH = [0.9, 0.95, 1.1];
const X = (c, k) => c.map((v) => v * k);
/** Equal intervals along the sides, never longer than asked */
export const intervals = (r) => Math.ceil(r.len / (r.edge ?? 60) - 0.02);

/** Every lamp of a runway. add(x, z, up, colour, size in metres, { dir, wide, flash, level }) ; papi(lamp, limit in degrees) */
export function layLights(r, height, main, add, papi) {
  const { x, z, ux, uz, len, width } = r, h = width / 2, n = intervals(r), caution = Math.min(600, len / 3);
  const row = (k, side, s) => [x + ux * s - uz * side * k, z + uz * s + ux * side * k];
  for (const [end, far] of [[r.a, false], [r.b, true]]) {
    // axes of a pilot landing on this end: s ahead of the threshold, u to the right
    const ex = far ? x + ux * len : x, ez = far ? z + uz * len : z, vx = far ? -ux : ux, vz = far ? -uz : uz, at = (s, u) => [ex + vx * s - vz * u, ez + vz * s + vx * u];
    const D = end.disp ?? 0, back = [-vx, 0.08, -vz], fwd = [vx, 0.08, vz], see = { dir: back };
    // sides: red before a displaced threshold, white, then yellow over the last stretch, each seen from its own direction and from abeam
    for (let i = 0; i <= n; i++) for (const q of [-1, 1]) { const s = len * i / n; add(...at(s, q * (h + 1.5)), 0.4, s < D - 1 ? RED : s > len - caution ? YELLOW : WHITE, 0.22, { dir: back, wide: true }); }
    // threshold in green, end in red
    const m = Math.max(6, Math.round(width / 3)); for (let i = 0; i <= m; i++) add(...at(D - 1, -h + width * i / m), D ? 0.08 : 0.3, X(GREEN, 1.3), 0.24, see);
    const e = Math.max(5, Math.round(width / 6)); for (let i = 0; i <= e; i++) add(...at(-2, -h + width * i / e), 0.3, X(RED, 1.2), 0.24, { dir: fwd });
    if (end.bars) for (const q of [-1, 1]) for (let i = 0; i < 5; i++) add(...at(D - 1, q * (h + 2 + i * 2.5)), 0.3, X(GREEN, 1.3), 0.24, see);
    if (end.flash) for (const q of [-1, 1]) add(...at(D - 1, q * (h + 12)), 0.8, X(FLASH, 5), 0.4, { dir: back, flash: true });
    // approach: [kind, length]. On short masts where the ground falls away
    const [kind, far0] = end.approach ?? (main ? ['simple', 420] : []), level = height(...at(D, 0)), lamp = (s, u, k) => add(...at(D - s, u), s < D ? 0.08 : 0.6, X(WHITE, k), 0.24, { dir: back, level });
    if (kind) {
      const full = kind === 'cat1', k = full ? 0.55 : 0.8, step = full ? 30 : 60, half = full ? 2 : 1;
      for (let s = step; s <= far0 + 1; s += step) for (let i = -half; i <= half; i++) lamp(s, i * (full ? 1 : 1.5), k);
      const bar = Math.min(300, far0); for (let u = 4.5; u <= 15; u += full ? 1.5 : 3) for (const q of [-1, 1]) lamp(bar, q * u, k);
    }
    if (r.centre) for (let s = Math.ceil((D + 1) / r.centre) * r.centre; s < len - 5; s += r.centre) { const left = len - s, red = left <= 300 || (left <= 900 && Math.round(s / r.centre) % 2 === 0); add(...at(s, 0.3), 0.08, red ? X(RED, 0.6) : X(WHITE, 0.35), 0.14, see); }
    if (end.touchdown) for (let s = 60; s <= Math.min(900, len / 2); s += 60) for (const q of [-1, 1]) for (let i = 0; i < 3; i++) add(...at(D + s, q * (9 + i * 1.5)), 0.08, X(WHITE, 0.35), 0.16, see);
    // PAPI: where its slope crosses the threshold at 15 m, as the glide shown on the sheet does
    const slope = end.papi ?? end.glide ?? 3; if (r.papi && slope > 0) for (const q of end.papiBoth ? [-1, 1] : [-1]) for (let k = 0; k < 4; k++) papi(add(...at(D + 15 / Math.tan(slope * DEG), q * (h + 15 + k * 9)), 0.6, X(WHITE, 3), 0.42, see), slope + [0.5, 0.17, -0.17, -0.5][k]);
  }
}

/** All the lamps of an aerodrome, and the one drawing they make */
export class Lamps {
  constructor(ap, height) {
    this.p = []; this.c = []; this.d = []; this.m = []; this.papis = [];
    const add = this.add = (x, z, up, col, size, { dir = [0, 0, 0], wide = false, flash = false, level = -1e9 } = {}) => {
      const g = height(x, z); this.p.push(x, clamp(level, g, g + 12) + up, z); this.c.push(...col, size); this.d.push(...dir); this.m.push(+wide, +flash); return this.p.length / 3 - 1;
    };
    ap.runways.forEach((r, i) => { if (r.lights) layLights(r, height, i === ap.runways.length - 1, add, (at, limit) => this.papis.push({ at, limit, x: this.p[at * 3], y: this.p[at * 3 + 1], z: this.p[at * 3 + 2] })); });
  }
  blue(x, z) { this.add(x, z, 0.35, X(BLUE, 0.28), 0.16); }
  flood(x, z) { this.add(x, z, 14, [0.8, 0.56, 0.3], 0.6); }
  mesh(mat, ox, oy, oz) {
    if (!this.p.length) return null; const g = this.geo = new THREE.BufferGeometry(), at = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    at('position', this.p.map((v, i) => v - [ox, oy, oz][i % 3]), 3); at('aCol', this.c, 4); at('aDir', this.d, 3); at('aMode', this.m, 2);
    const m = new THREE.Points(g, mat); m.position.set(ox, oy, oz); m.renderOrder = 8; return m;
  }
  /** Each unit of the PAPI turns from red to white as the eye rises through its own angle */
  update(cam) {
    for (const p of this.papis) {
      const d = Math.hypot(cam.x - p.x, cam.z - p.z); if (d > 25000) continue; const w = clamp((Math.atan2(cam.y - p.y, d) / DEG - p.limit) / 0.05 + 0.5, 0, 1);
      if (p.w !== w) { p.w = w; const a = this.geo.attributes.aCol; a.setXYZ(p.at, 3, 0.1 + 2.5 * w, 0.05 + 1.8 * w); a.needsUpdate = true; }
    }
  }
}

export function lampMaterial() {
  return new THREE.ShaderMaterial({ vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, uniforms: { ...U, uPx: { value: 600 }, uMin: { value: 2 }, uLamp: { value: 1 }, uHalo: { value: 0.03 } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
}
/** What the lamps are worth on the picture: px, size in pixels of one radian ; high, height of the picture ; night, 0 to 1 */
export function lampLevel(mat, { px, high, night, exposure }) {
  const u = mat.uniforms; u.uPx.value = px; u.uMin.value = clamp(high / 420, 1.7, 5); u.uLamp.value = (0.4 + 15 * smooth(0, 1, night)) / exposure; u.uHalo.value = 0.006 + 0.03 * night;
}
