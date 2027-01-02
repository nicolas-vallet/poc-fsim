// The sea, entirely computed: no picture of it is stored. Its floor slopes away from the real coastline, the light is
// absorbed on the way down and back (hence turquoise on sand, blue offshore), and the surface is a sum of wind waves.
// Waves too small for a pixel are not lost: their slopes widen the reflection of the sun and dull the one of the sky.
import * as THREE from 'three';
import { CLOUD_TILE } from './atmosphere.js';
import { clamp, hash, smooth, wrap180, DEG, KT } from '../geo.js';

// layers of waves: side of the square that repeats (m), turned from the wind (degrees), share of the slopes
const LAYERS = [[733, -14, 0.06], [271, 17, 0.13], [97, -24, 0.21], [37.3, 31, 0.24], [13.7, -38, 0.21], [4.9, 48, 0.15]], FAR = 65536;
const six = (f) => Array.from({ length: 6 }, f);
export const S = {
  uWave: { value: null }, uSeaL: { value: six(() => new THREE.Vector4(1, 0, 1, 0)) }, uSeaO: { value: six(() => new THREE.Vector2()) },
  uSeaW: { value: new THREE.Vector4(0.002, 0.3, 4, 0) },      // slopes never drawn (variance), height of the waves (m), wind (m/s), share of white horses
  uSeaAt: { value: new THREE.Vector2() }, uSeaGust: { value: new THREE.Vector2() }, uSeaDir: { value: new THREE.Vector4(1, 0, 0, 0) },
};

/** What surfaces share to look like water; needs WORLD and uNoise */
export const SEA = /* glsl */`
uniform sampler2D uWave; uniform vec4 uSeaL[6],uSeaW,uSeaDir; uniform vec2 uSeaO[6],uSeaAt,uSeaGust;
// slope of the surface at q (metres from the eye), variance of the slopes that this pixel cannot show, height
void waves(vec2 q,vec2 gx,vec2 gy,float force,out vec2 s,out float var,out float h){
  s=vec2(0.); h=0.; var=(uSeaW.x+.0004)*force; float px=sqrt(max(dot(gx,gx),dot(gy,gy))),near=sqrt(min(dot(gx,gx),dot(gy,gy)));
  for(int i=0;i<6;i++){
    vec4 l=uSeaL[i]; float a=l.w*force; if(a<1e-4)continue; if(near*l.z>.35){var+=a*a;continue;}
    mat2 R=mat2(l.x,-l.y,l.y,l.x); vec4 t=textureGrad(uWave,R*q*l.z+uSeaO[i],R*gx*l.z*.6,R*gy*l.z*.6);
    s+=a*(t.xy*R); h+=a*t.z/l.z; var+=a*a*max(t.w-dot(t.xy,t.xy),0.);
  }
}
/** Light sent back by the surface: sky, clouds, and the glitter of the sun or of the moon */
vec3 mirror(vec3 v,vec2 s,float var,float sun){
  vec3 n=normalize(vec3(-s.x,1.,-s.y)); float sg=sqrt(var*.5),c=clamp(dot(-v,n),0.,1.),F=.02+.98*pow(1.-c,5.*exp(-2.69*sg))/(1.+22.7*pow(sg,1.5));
  vec3 r=reflect(v,n); r.y=abs(r.y)+sg*1.3*(1.-c); r=normalize(r); vec3 R=hazeAt(r);
  if(uCloud.x>.02&&uOver<.9&&r.y>.03){ vec2 u=uCamXZ+(vRel.xz+r.xz*uCloud.y/r.y)/${CLOUD_TILE}.+uCloudOff; float k=smoothstep(1.-uCloud.x,1.-uCloud.x+.28,textureLod(uCloudMap,u,1.5+sg*12.).r); R=mix(R,uAmb*.27+uSunCol*.085,k*.75*smoothstep(.03,.18,r.y)*(1.-uOver)); }
  vec3 L=R*F,H=normalize(uSunDir-v);
  if(H.y>.05){ vec2 e=-H.xz/H.y-s; float w=max(var,2.5e-4),p=exp(-dot(e,e)/w)/(3.1416*w),f=.02+.98*pow(1.-max(dot(-v,H),0.),5.),y2=H.y*H.y; L+=min(uSunCol*sun*f*p/(4.*y2*y2*max(-v.y,.03+sg*.35)),vec3(900.))*smoothstep(-.01,.03,uSunDir.y); }
  return L;
}
/** far: metres from the shore ; steep: 0 by a plain, 1 under cliffs ; gx, gy: how the place moves from a pixel to the next */
vec3 seaLight(vec3 v,float D,float far,float steep,float sun,vec2 gx,vec2 gy){
  vec2 q=vRel.xz,P=q+uSeaAt; float px=sqrt(max(dot(gx,gx),dot(gy,gy))),lod=log2(sqrt(px*min(length(gx),length(gy)))*float(textureSize(uNoise,0).x)+1e-6);
  // from one stretch of water to the next: gusts that darken it, smooth streaks drawn out by the wind, shelter under the coast
  float g1=textureLod(uNoise,(P+uSeaGust)/32768.,lod-15.).b,g2=textureLod(uNoise,(P+uSeaGust*2.)/4096.,lod-12.).b;
  mat2 W=mat2(uSeaDir.x,-uSeaDir.y,uSeaDir.y,uSeaDir.x); vec2 k=vec2(1./26000.,1./2600.); float streak=textureLod(uNoise,(W*q)*k+uSeaDir.zw,lod-11.3).b;
  float force=mix(.55,1.3,smoothstep(.30,.68,g1*.55+g2*.45)); force*=1.-.40*smoothstep(.58,.76,streak)*smoothstep(11.,5.,uSeaW.z); force*=mix(1.,.45+.55*smoothstep(0.,1800.,far),.35+.45*steep);
  vec2 s; float var,h; waves(q,gx,gy,force,s,var,h);
  // the floor, seen through the waves that bend the view
  float n1=textureLod(uNoise,P/2048.,lod-11.).b,d0=far*mix(.017,.085,steep); vec2 B=P+s*min(d0,12.)*1.2;
  vec4 n2=textureLod(uNoise,B/512.,lod-9.); float depth=max(far+(n2.b-.5)*min(far*.9,90.),0.)*mix(.017,.085,steep)*(.5+1.*n1)+smoothstep(900.,5000.,far)*70.+.15;
  vec3 K=mix(vec3(.34,.070,.055),vec3(.33,.052,.026),smoothstep(.1,.5,steep)),deep=mix(vec3(.0035,.0185,.0440),vec3(.0045,.0270,.0450),g1*.8)+vec3(.004,.016,.010)*(1.-steep)*exp(-far/2600.);
  vec3 W2=deep*(1.-exp(-K*depth*2.));
  if(depth<45.){
    float weed=smoothstep(.43,.58,n2.b*.5+textureLod(uNoise,B/1024.+.37,lod-10.).b*.5)*smoothstep(1.5,5.,depth+steep*3.); vec4 n3=textureLod(uNoise,B/32.,lod-5.);
    vec3 floor_=mix(vec3(.50,.45,.33)*(.9+.25*n3.b),mix(vec3(.030,.045,.022),vec3(.10,.095,.07),steep*n3.g)*(.6+.8*n3.g),weed);
    if(px<1.5){ float ca=textureGrad(uWave,B/9.3+uSeaO[4],gx/9.3,gy/9.3).z-textureGrad(uWave,B.yx/7.1-uSeaO[5],gx/7.1,gy/7.1).z; floor_*=1.+1.1*sun*(smoothstep(.022,.0,abs(ca))-.35)*exp(-depth*.28)*(1.-px/1.5); }      // light gathered by the waves, dancing on the bottom
    W2+=floor_*.54*exp(-K*depth*2.15);
  }
  float crest=h/max(uSeaW.y,.05),lit=max(uSunDir.y,0.); vec3 L=W2*.3183*(uSunCol*lit*sun*(1.-.35*pow(1.-lit,4.))+uAmb);
  L+=vec3(.002,.030,.026)*uSunCol*sun*max(crest,0.)*max(uSeaW.y-.15,0.)*.25*(.3+pow(max(dot(vec3(v.x,0.,v.z),uSunDir),0.),3.))*exp(-D/600.);      // the sun through the top of the waves
  vec2 curve=q/RE; L+=mirror(v,s-curve,var,sun);
  // foam: white horses in the wind, and where the sea meets the land
  float grain=px<5.?textureLod(uNoise,P/16.+s*.05,lod-4.).r:.5,show=1.-smoothstep(.7,4.,px),wh=uSeaW.w*force*force,foam=mix(wh*.55,smoothstep(1.55-wh*9.,2.3-wh*9.,crest+grain*.9)*smoothstep(0.,.004,wh),show);
  float roll=.5+.5*sin(far*.42+uTime*.85+n2.g*7.+n1*20.),beat=mix(.5,smoothstep(.72,.98,roll),1.-smoothstep(2.,9.,px)); foam+=beat*smoothstep(26.,3.,far)*clamp(.12+uSeaW.y*.45,0.,.7)*(.5+grain)+smoothstep(5.,0.,far)*.35*(.4+grain);
  foam=clamp(foam,0.,.9); return mix(L,vec3(.62)*.3183*(uSunCol*lit*sun+uAmb)*(.75+.4*grain),foam);
}`;

/** In-place FFT of n × n complex numbers (n a power of 2) */
function fft2(re, im, n) {
  const line = (o, d) => {
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = o + i * d, c = o + j * d; let t = re[a]; re[a] = re[c]; re[c] = t; t = im[a]; im[a] = im[c]; im[c] = t; } }
    for (let L = 2; L <= n; L <<= 1) for (let k = 0, h = L >> 1; k < h; k++) { const w = 2 * Math.PI * k / L, c = Math.cos(w), s = Math.sin(w); for (let i = k; i < n; i += L) { const a = o + i * d, b = a + h * d, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
  };
  for (let i = 0; i < n; i++) line(i * n, 1); for (let i = 0; i < n; i++) line(i, n);
}
/** A square of wind waves running towards +x: slopes (r, g, of variance 1 together), height (b), squared slope (a), which mipmaps average */
export function waveField(n = 512) {
  const re = new Float32Array(n * n), im = new Float32Array(n * n), h = new Float32Array(n * n), out = new Float32Array(n * n * 4), M = n - 1;
  for (let j = -90; j <= 90; j++) for (let i = -90; i <= 90; i++) {
    const k = Math.hypot(i, j); if (k < 4 || k > 90) continue; const c = i / k, a = (Math.max(c, 0) ** 2 + 0.06) / (k * k) * smooth(3, 7, k) * Math.sqrt(-2 * Math.log(1 - 0.999 * hash(i, j, 701))), p = 6.2832 * hash(i, j, 702), o = (j & M) * n + (i & M);
    re[o] = a * Math.cos(p); im[o] = a * Math.sin(p);
  }
  fft2(re, im, n); const at = (f, x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, q = (u, v) => f[(v & M) * n + (u & M)]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
  const slopes = (f, k) => { let v = 0; for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const a = (f[y * n + ((x + 1) & M)] - f[y * n + ((x - 1) & M)]) * n / 2 * k, b = (f[((y + 1) & M) * n + x] - f[((y - 1) & M) * n + x]) * n / 2 * k; out[i * 4] = a; out[i * 4 + 1] = b; v += a * a + b * b; } return v / (n * n); };
  const k0 = 1 / Math.sqrt(slopes(re, 1)); slopes(re, k0); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) h[i] = at(re, x - out[i * 4] * 1.5, y - out[i * 4 + 1] * 1.5);      // crests drawn in, troughs spread, as gravity waves are
  const k = 1 / Math.sqrt(slopes(h, 1)); slopes(h, k); for (let i = 0; i < n * n; i++) { out[i * 4 + 2] = h[i] * k; out[i * 4 + 3] = out[i * 4] ** 2 + out[i * 4 + 1] ** 2; } return out;
}
function waveTexture() {
  const n = 512, f = waveField(n), d = new Uint16Array(f.length); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(f[i]);
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.HalfFloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

export class Sea {
  constructor() { S.uWave.value = waveTexture(); this.dir = null; this.at = null; this.off = LAYERS.map((_, i) => [hash(i, 1, 711), hash(i, 2, 711)]); this.gust = [0, 0]; this.slick = [0, 0]; this.wind = null; }
  /** cam: eye ; w: weather. The pattern is carried along with the eye, so that it stays in place whatever the wind turns to */
  update(cam, w, dt) {
    const ms = w.windKt * KT, goal = w.windDir + 90, k = 1 - Math.exp(-Math.min(dt, 1) / 25);      // towards where the wind blows, as an angle from the east, turning south
    if (this.dir == null) { this.dir = goal; this.wind = ms; } this.dir += wrap180(goal - this.dir) * k; this.wind += (ms - this.wind) * (dt > 1 ? 1 : k * 3); const W = this.wind, total = 0.003 + 0.00512 * W, longest = clamp(0.55 * W * W, 1.5, 120), old = this.at ?? cam, dx = cam.x - old.x, dz = cam.z - old.z; this.at = { x: cam.x, z: cam.z }; let high = 0; const shares = LAYERS.map(([L, , share]) => share * smooth(longest * 1.9, longest * 0.55, L / 8)), some = Math.max(0.3, shares.reduce((a, b) => a + b));      // in a light wind the small waves have it all
    LAYERS.forEach(([L, turn], i) => {
      const a = (this.dir + turn) * DEG, c = Math.cos(a), s = Math.sin(a), mid = L / 8, speed = Math.sqrt(9.81 * mid / 6.2832), o = this.off[i]; o[0] = (o[0] + (c * dx + s * dz - speed * Math.min(dt, 1)) / L) % 1; o[1] = (o[1] + (-s * dx + c * dz) / L) % 1;
      const amp = Math.sqrt(total * shares[i] / some + (i < 2 ? 0.00022 : 0)); high += (amp * L / 45) ** 2; S.uSeaL.value[i].set(c, s, 1 / L, amp); S.uSeaO.value[i].set(o[0], o[1]);      // some swell is always there
    });
    S.uSeaW.value.set(total * 0.16, Math.sqrt(high) * 1.4, W, clamp(3.84e-6 * W ** 3.41, 0, 0.12)); const m = (v) => ((v % FAR) + FAR) % FAR; S.uSeaAt.value.set(m(cam.x), m(cam.z));
    const a = this.dir * DEG, c = Math.cos(a), s = Math.sin(a), D = 8 * 4096; this.gust[0] = (this.gust[0] - c * W * 0.5 * dt) % D; this.gust[1] = (this.gust[1] - s * W * 0.5 * dt) % D; S.uSeaGust.value.set(...this.gust); this.slick[0] = (this.slick[0] + (c * dx + s * dz) / 26000) % 1; this.slick[1] = (this.slick[1] + (-s * dx + c * dz) / 2600) % 1; S.uSeaDir.value.set(c, s, this.slick[0], this.slick[1]);
  }
}
