// Terrain: a quadtree of tiles whose depth follows the data. Where only a 138 m relief is known the
// tree stops early; around Salta, or next to a runway, it goes down to 16 m cells.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { clamp } from '../geo.js';

const N = 64, ROOT = 65536;

const VERT = /* glsl */`
${VERT_HEAD}
uniform vec4 uRectA,uRectB,uRectN,uRectC,uRectD; varying vec2 vA,vB,vN,vC,vD,vLoc;
void main(){
  vec4 w=modelMatrix*vec4(position,1.); vec2 p=position.xz; vLoc=p;
  vA=(p-uRectA.xy)*uRectA.zw; vB=(p-uRectB.xy)*uRectB.zw; vN=(p-uRectN.xy)*uRectN.zw; vC=(p-uRectC.xy)*uRectC.zw; vD=(p-uRectD.xy)*uRectD.zw;
  gl_Position=place(modelViewMatrix*vec4(position,1.),0.);
}`;

const FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; varying vec2 vA,vB,vN,vC,vD,vLoc;
uniform sampler2D uImgA,uImgB,uNrmA,uNrmB,uCovA,uCovB,uNoise,uShade; uniform vec3 uHas; uniform vec4 uBand; uniform vec2 uSnow;
float border(vec2 u,float b){vec2 m=min(u,1.-u);return smoothstep(0.,b,min(m.x,m.y));}
float hash2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
vec3 lamps(vec2 p,float px,float built){                      // street lights, each one kept visible at its own scale
  vec3 L=vec3(0.); float cell=32.;
  float lod=max(0.,log2(px*2.2/cell)),k=floor(lod),f=fract(lod);
  for(int j=0;j<2;j++){
    float c=cell*exp2(k+float(j)); vec2 q=p/c,i=floor(q); vec2 o=vec2(hash2(i+3.1),hash2(i+7.7))*.6+.2;
    float d=length(fract(q)-o)*c,r=max(px*.8,3.5); float on=step(hash2(i+1.3),built*1.15);
    vec3 tint=mix(vec3(1.,.58,.22),vec3(.95,.95,1.),step(.62,hash2(i+5.5)));
    L+=tint*on*exp(-d*d/(r*r))*(j==0?1.-f:f)*(c*c/(cell*cell))/(1.+px*px*.02)*(2.4);
    if(px<8.)L+=tint*on*exp(-d/16.)*.05*(j==0?1.-f:f);
  }
  return L;
}
void main(){
  float D=length(vRel); vec3 v=vRel/D;
  float wb=uHas.x*border(vB,uBand.x),wn=uHas.y*border(vN,uBand.y),wc=uHas.z*border(vD,uBand.z);
  vec3 alb=texture(uImgA,vA).rgb; if(wb>0.)alb=mix(alb,texture(uImgB,vB).rgb,wb);
  vec3 nA=texture(uNrmA,vA).rgb; if(wn>0.)nA=mix(nA,texture(uNrmB,vN).rgb,wn);
  vec4 cov=texture(uCovA,vC); if(wc>0.)cov=mix(cov,texture(uCovB,vD),wc);
  alb*=.3558; alb=max(alb,vec3(.004));
  vec3 n=normalize(vec3(nA.x,sqrt(max(0.,1.-dot(nA.xy,nA.xy))),nA.y));

  // detail the satellite cannot see, chosen by what grows there
  vec2 p=vLoc; float open=1.-max(cov.r,cov.b);
  vec4 t1=texture(uNoise,p/8.),t2=texture(uNoise,p/64.)*.5+texture(uNoise,mat2(.5,-1.,1.,.5)*p/256.)*.5,t3=texture(uNoise,p/1024.),t4=texture(uNoise,p/16.+.3)*.55+texture(uNoise,mat2(1.,.5,-.5,1.)*p/128.)*.45;
  float f1=exp(-D/90.),f2=exp(-D/(900.+2600.*(1.-max(cov.r,max(cov.g,cov.b))))),f3=exp(-D/(wb>.5?5000.:22000.));
  float m=1.+f1*(t1.r-.5)*.5*open+f1*(t1.a-.5)*.4*cov.g+f2*(t4.b-.5)*.55+f2*(t2.g-.5)*.35+f3*(t3.b-.5)*.45;
  float canopy=cov.r*exp(-D/9000.);
  m*=mix(1.,.55+.95*t2.g*t4.g*2.,canopy*.8);
  float bare=(1.-cov.r)*(1.-cov.g)*(1.-cov.b)*(1.-cov.a),steep=smoothstep(.985,.80,n.y),alt=uCamAlt+vRel.y+dot(vRel.xz,vRel.xz)/1.2742e7;
  vec2 st=vec2(alt/46.+t3.b*1.6,(p.x+p.y)/1400.); float strata=texture(uNoise,st).g*.55+texture(uNoise,st*vec2(5.3,2.)).r*.45;   // beds of rock on bare slopes
  vec4 t5=texture(uNoise,mat2(.8,-.6,.6,.8)*p/231.); m+=bare*((t5.g-.5)*.5+(t5.b-.5)*.5)*exp(-D/9000.); m+=bare*(steep*(strata-.5)*1.15*exp(-D/9000.)+(t2.g-.5)*.45*exp(-D/2500.)); n=normalize(n+vec3(t2.r-t2.g,0.,t2.b-t2.a)*bare*(.25+.5*steep)*exp(-D/3000.));
  alb*=max(m,.12);
  alb=mix(alb,alb*vec3(1.13,1.03,.72)+vec3(.008,.006,0.),cov.g*f2*(t4.r-.3)*.9);
  alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.02,.98,.92)*.62,cov.b*exp(-D/2500.)*.75);   // streets and yards between the houses drawn near by
  n=normalize(n+vec3(t1.r-t1.g,0.,t1.b-t1.a)*.14*f1+vec3(t2.r-t2.g,0.,t2.b-t2.a)*(.12+.6*canopy)*f2);

  if(uSnow.y>0.){ alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.16,1.0,.74),uSnow.y*(.6*cov.g+.3*cov.r)); }                     // straw and bare woods of winter
  float snow=smoothstep(uSnow.x-200.,uSnow.x+350.,alt+(t3.b-.5)*420.+n.z*220.)*smoothstep(.42,.72,n.y+(t4.g-.5)*.25)*(1.-smoothstep(.3,.6,cov.a));
  alb=mix(alb,vec3(.74,.78,.84)*(.94+.12*t2.g),snow*(1.-.62*cov.r)*(1.-.45*cov.b));

  float sun=texture(uShade,vA).r*cloudShadow(vRel)*planeShadow(vRel);
  alb*=1.-.35*uWet*(1.-cov.r);
  vec3 L=shade(alb,n,nA.z,sun,vRel);
  float water=smoothstep(.45,.6,cov.a);
  if(water>0.){
    vec3 wn2=normalize(vec3((t4.r-.5)*.05+(t2.r-.5)*.03,1.,(t4.g-.5)*.05+(t2.b-.5)*.03)); vec3 r=reflect(v,wn2); r.y=abs(r.y)+.02;
    float F=.02+.98*pow(1.-max(dot(-v,wn2),0.),5.);
    vec3 W=alb*.3183*(uSunCol*max(uSunDir.y,0.)*sun+uAmb)*.8+F*skyAt(normalize(r))+uSunCol*sun*F*pow(max(dot(normalize(r),uSunDir),0.),420.)*55.;
    L=mix(L,W,water);
  }
  if(uNight>.01){ float px=length(fwidth(vLoc)); L+=uNight*lamps(p,px,cov.b*smoothstep(.15,.5,cov.b))*.03; }
  gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;

function normalMap(src) {
  const { data: q, width: W, height: H } = src, dx = src.sx / W, dz = src.sz / H, o = new Uint16Array(W * H * 4), h2 = THREE.DataUtils.toHalfFloat;
  // openness: how far a cell lies below its surroundings
  const R = Math.max(2, Math.round(420 / dx)), blur = new Float32Array(W * H), tmp = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -R; x < W; x++) { s += q[y * W + Math.min(W - 1, x + R)] - (x - R - 1 >= -R ? q[y * W + Math.max(0, x - R - 1)] : 0); if (x === -R) { s = 0; for (let k = -R; k <= R; k++) s += q[y * W + clamp(k - R, 0, W - 1)]; } if (x >= 0) tmp[y * W + x] = s / (2 * R + 1); } }
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let s = 0, c = 0; for (let k = -R; k <= R; k += Math.max(1, R >> 1)) { s += tmp[clamp(y + k, 0, H - 1) * W + x]; c++; } blur[y * W + x] = s / c; }
  const one = h2(1);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const a = q[i - (x > 0)], b = q[i + (x < W - 1)], c = q[i - (y > 0 ? W : 0)], d = q[i + (y < H - 1 ? W : 0)];
    const gx = (a - b) * 0.25 / dx, gz = (c - d) * 0.25 / dz, l = 1 / Math.hypot(gx, 1, gz);
    o[i * 4] = h2(gx * l); o[i * 4 + 1] = h2(gz * l); o[i * 4 + 2] = h2(clamp(1 - (blur[i] - q[i]) * 0.5 / (R * dx) * 1.6, 0.45, 1.1)); o[i * 4 + 3] = one;
  }
  const t = new THREE.DataTexture(o, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  return finish(t);
}
function finish(t) {
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.needsUpdate = true; return t;
}
function coverMap(src) {
  const d = src.data, o = new Uint8Array(d.length * 4);
  for (let i = 0; i < d.length; i++) { const c = d[i], k = i * 4; o[k] = c === 1 ? 255 : c === 2 ? 70 : 0; o[k + 1] = c === 3 || c === 4 || c === 9 ? 255 : c === 2 ? 90 : 0; o[k + 2] = c === 5 ? 255 : 0; o[k + 3] = c === 8 ? 255 : 0; }
  return finish(new THREE.DataTexture(o, src.width, src.height, THREE.RGBAFormat));
}

export class Terrain {
  constructor(catalog, noise) {
    this.cat = catalog; this.group = new THREE.Group(); this.detail = 2; this.tiles = new Map(); this.free = []; this.pending = 0;
    for (const s of catalog.image) s.tex = finish(new THREE.Texture(s.bitmap));
    for (const s of catalog.relief) s.tex = normalMap(s);
    for (const s of catalog.cover) s.tex = coverMap(s);
    this.noise = { value: noise }; this.shadeInit();
    // shared index, with a skirt around the tile to hide cracks between depths
    const idx = [], M = N + 1, id = (x, y) => y * M + x;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = id(x, y), b = a + 1, c = a + M, d = c + 1; (x + y) & 1 ? idx.push(a, c, b, b, c, d) : idx.push(a, c, d, a, d, b); }
    this.rim = []; for (let x = 0; x < N; x++) this.rim.push(id(x, 0)); for (let y = 0; y < N; y++) this.rim.push(id(N, y)); for (let x = N; x > 0; x--) this.rim.push(id(x, N)); for (let y = N; y > 0; y--) this.rim.push(id(0, y));
    const L = this.rim.length, base = M * M;
    for (let i = 0; i < L; i++) { const a = this.rim[i], b = this.rim[(i + 1) % L], c = base + i, d = base + (i + 1) % L; idx.push(a, b, c, b, d, c, a, c, b, b, c, d); }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1); this.verts = base + L;
  }
  shadeInit() {   // shadows of the mountains, swept along the sun on a half-size copy of the widest relief
    const s = this.cat.relief[0], W = s.width >> 1, H = s.height >> 1, h = this.sh = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) h[y * W + x] = Math.max(s.data[2 * y * s.width + 2 * x], s.data[(2 * y + 1) * s.width + 2 * x + 1]) * 0.5;
    this.sw = W; this.shh = H; this.sBuf = new Float32Array(W * H); this.sOut = new Uint8Array(W * H).fill(255);
    this.shade = new THREE.DataTexture(this.sOut, W, H, THREE.RedFormat); this.shade.magFilter = this.shade.minFilter = THREE.LinearFilter; this.shade.wrapS = this.shade.wrapT = THREE.MirroredRepeatWrapping; this.shade.unpackAlignment = 1; this.shade.needsUpdate = true;
    this.sdir = new THREE.Vector3(9, 9, 9); this.cell = [s.sx / W, s.sz / H];
  }
  dispose() { for (const t of this.tiles.values()) { t.geometry.dispose(); t.material.dispose(); } for (const l of ['image', 'relief', 'cover']) for (const s of this.cat[l]) { s.tex.dispose(); s.bitmap?.close(); } this.shade.dispose(); }
  updateShade(sun) {
    if (this.sdir.distanceTo(sun) < 0.004) return; this.sdir.copy(sun);
    const W = this.sw, H = this.shh, h = this.sh, b = this.sBuf, o = this.sOut;
    if (sun.y > 0.75 || sun.y < -0.05) { o.fill(sun.y > 0 ? 255 : 0); this.shade.needsUpdate = true; return; }
    const cx = sun.x / this.cell[0], cz = sun.z / this.cell[1], major = Math.abs(cx) > Math.abs(cz), k = 1 / Math.max(Math.abs(cx), Math.abs(cz));
    const sx = cx * k, sz = cz * k, step = Math.hypot(sx * this.cell[0], sz * this.cell[1]), drop = step * Math.max(sun.y, 0.0) / Math.hypot(sun.x, sun.z), soft = 30 + 90 * sun.y;
    const A = major ? W : H, B = major ? H : W, dirA = (major ? sx : sz) > 0 ? -1 : 1, sl = major ? sz : sx;
    for (let i = 0; i < A; i++) {
      const a = dirA > 0 ? i : A - 1 - i, pa = a - dirA;
      for (let j = 0; j < B; j++) {
        const at = major ? j * W + a : a * W + j; let s = -1;
        if (i) { const f = j + sl, j0 = Math.floor(f), t = f - j0; if (j0 >= 0 && j0 + 1 < B) { const u = major ? j0 * W + pa : pa * W + j0, v = major ? (j0 + 1) * W + pa : pa * W + j0 + 1; s = Math.max(b[u] * (1 - t) + b[v] * t - drop); } }
        b[at] = Math.max(h[at], s); o[at] = 255 * clamp(1 - (s - h[at]) / soft, 0, 1);
      }
    }
    this.shade.needsUpdate = true;
  }
  shadeAt(x, z) { const s = this.cat.relief[0], u = clamp((x - s.x0) / s.sx * this.sw | 0, 0, this.sw - 1), v = clamp((z - s.z0) / s.sz * this.shh | 0, 0, this.shh - 1); return this.sOut[v * this.sw + u] / 255; }

  /** Size of the smallest useful tile here: this is where the resolution varies with the data */
  minSize(x, z, size) {
    const c = this.cat; if (c.padsIn(x, z, x + size, z + size).length) return 1024;
    const f = c.finest('relief', x, z, x + size, z + size), cell = f ? f.cell : c.relief[0].cell;
    return clamp(2 ** Math.ceil(Math.log2(cell * 0.55 * N)), 1024, ROOT);
  }
  build(x0, z0, size) {
    const c = this.cat, M = N + 1, step = size / N, pos = new Float32Array(this.verts * 3);
    const src = c.relief.filter((s) => s.touches(x0, z0, x0 + size, z0 + size)), pads = c.padsIn(x0, z0, x0 + size, z0 + size);
    const cy = c.height(x0 + size / 2, z0 + size / 2, src, pads); let lo = 1e9, hi = -1e9;
    for (let j = 0, k = 0; j < M; j++) for (let i = 0; i < M; i++, k += 3) {
      const h = c.height(x0 + i * step, z0 + j * step, src, pads) - cy; pos[k] = i * step; pos[k + 1] = h; pos[k + 2] = j * step;
      if (h < lo) lo = h; if (h > hi) hi = h;
    }
    const skirt = size * 0.03 + 4;
    this.rim.forEach((v, i) => { const k = (M * M + i) * 3; pos[k] = pos[v * 3]; pos[k + 1] = pos[v * 3 + 1] - skirt; pos[k + 2] = pos[v * 3 + 2]; });
    const g = new THREE.BufferGeometry(); g.setIndex(this.index); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.7072, (hi - lo) / 2 + skirt) + size * size / 1.2e7);
    const rect = (s) => new THREE.Vector4(s.x0 - x0, s.z0 - z0, 1 / s.sx, 1 / s.sz), pick = (l) => c.finest(l, x0, z0, x0 + size, z0 + size);
    const iB = pick('image'), nB = pick('relief'), cB = pick('cover'), iA = c.image[0], nA = c.relief[0], cA = c.cover[0];
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, toneMapped: false, uniforms: { ...U,
      uImgA: { value: iA.tex }, uImgB: { value: (iB ?? iA).tex }, uNrmA: { value: nA.tex }, uNrmB: { value: (nB ?? nA).tex }, uCovA: { value: cA.tex }, uCovB: { value: (cB ?? cA).tex },
      uNoise: this.noise, uShade: { value: this.shade }, uHas: { value: new THREE.Vector3(+!!iB, +!!nB, +!!cB) }, uBand: { value: new THREE.Vector4(0.06, 0.06, 0.06, 0) },
      uRectA: { value: rect(iA) }, uRectB: { value: rect(iB ?? iA) }, uRectN: { value: rect(nB ?? nA) }, uRectC: { value: rect(cA) }, uRectD: { value: rect(cB ?? cA) } } });
    const m = new THREE.Mesh(g, mat); m.position.set(x0, cy, z0); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.userData = { lo: lo + cy, hi: hi + cy };
    return m;
  }
  /** Choose tiles for this camera. Builds at most `budget` tiles; until children exist their parent stays. */
  update(cam, budget = 2) {
    const seen = new Set(); this.pending = 0; let left = budget;
    const get = (x, z, size) => {
      const key = x + ',' + z + ',' + size; let t = this.tiles.get(key);
      if (!t) { if (left <= 0) { this.pending++; return null; } left--; t = this.build(x, z, size); t.visible = false; this.group.add(t); this.tiles.set(key, t); }
      t.userData.used = this.frame; return t;
    };
    this.frame = (this.frame ?? 0) + 1;
    const visit = (x, z, size) => {
      const t = get(x, z, size); if (!t) return false;
      const dx = Math.max(x - cam.x, 0, cam.x - x - size), dz = Math.max(z - cam.z, 0, cam.z - z - size), dy = Math.max(t.userData.lo - cam.y, 0, cam.y - t.userData.hi);
      if (Math.hypot(dx, dy, dz) < size * this.detail * 0.6 && size > this.minSize(x, z, size)) {
        const h = size / 2, kids = [[x, z], [x + h, z], [x, z + h], [x + h, z + h]];
        const ready = kids.map(([a, b]) => get(a, b, h)).every(Boolean);
        if (ready) { for (const [a, b] of kids) visit(a, b, h); return true; }
      }
      seen.add(t); return true;
    };
    const ci = Math.floor(cam.x / ROOT), cj = Math.floor(cam.z / ROOT);
    for (let j = -3; j < 4; j++) for (let i = -3; i < 4; i++) {
      const x = (ci + i) * ROOT, z = (cj + j) * ROOT; if (Math.hypot(Math.max(x - cam.x, 0, cam.x - x - ROOT), Math.max(z - cam.z, 0, cam.z - z - ROOT)) < 190000) visit(x, z, ROOT);
    }
    for (const [k, t] of this.tiles) { t.visible = seen.has(t); if (!t.visible && this.frame - t.userData.used > 600) { this.group.remove(t); t.geometry.dispose(); t.material.dispose(); this.tiles.delete(k); } }
    return this.pending;
  }
}
