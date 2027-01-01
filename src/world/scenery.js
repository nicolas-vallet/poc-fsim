// Scenery made from the land cover: trees, cacti and houses, placed by a fixed hash so that the same
// place always looks the same. Cells are built around the aeroplane and dropped behind it.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { hash, toX, toZ, clamp, smooth } from '../geo.js';

const CELL = 512;

function treeAtlas(alps) {          // four plants: broadleaf, eucalyptus, shrub, cardón cactus or spruce
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S; const g = c.getContext('2d');
  let n = 1; const rnd = () => hash(n++, 77);
  const leaf = (x, y, r, l) => { g.fillStyle = `rgb(${l},${l},${l})`; g.beginPath(); g.ellipse(x, y, r, r * (0.55 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill(); };
  const crown = (cx, cy, rx, ry, count, r, hole) => {
    const blobs = Array.from({ length: 16 }, () => { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 0.72; return [cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, 0.28 + rnd() * 0.24]; });
    for (let i = 0; i < count; i++) {
      const b = blobs[rnd() * 16 | 0], a = rnd() * 6.28, d = Math.sqrt(rnd()), x = b[0] + Math.cos(a) * d * b[2] * rx, y = b[1] + Math.sin(a) * d * b[2] * ry;
      if (rnd() < hole && d > 0.7) continue;
      leaf(x, y, r * (0.5 + rnd()), 95 + 120 * (i / count) * (0.55 + 0.45 * rnd()) - 30 * ((y - cy) / ry));
    }
  };
  const trunk = (x, y0, y1, w) => { g.strokeStyle = 'rgb(70,64,58)'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y1); g.quadraticCurveTo(x + 4, (y0 + y1) / 2, x - 2, y0); g.stroke(); };
  g.save(); trunk(128, 130, 254, 11); crown(128, 108, 112, 100, 2600, 7, 0.4); g.restore();
  g.save(); g.translate(S, 0); g.beginPath(); g.rect(0, 0, S, S); g.clip(); trunk(128, 40, 254, 8); crown(128, 100, 58, 96, 1700, 6, 0.55); g.restore();
  g.save(); g.translate(S * 2, 0); g.beginPath(); g.rect(0, 0, S, S); g.clip(); for (let i = 0; i < 7; i++) trunk(70 + i * 18, 130, 254, 3); crown(128, 158, 116, 92, 1500, 6, 0.6); g.restore();
  g.save(); g.translate(S * 3, 0); g.lineCap = 'round';
  if (alps) { trunk(128, 200, 254, 9); for (let i = 0; i < 2600; i++) { const t = i / 2600, y = 236 - 228 * t, w = (1 - t) * 74 * (0.72 + 0.28 * Math.abs(Math.sin(y * 0.19))) + 3, x = (rnd() + rnd() - 1) * w; leaf(128 + x, y + Math.abs(x) * 0.18, 5 * (0.5 + rnd()) * (1 - 0.5 * t), 80 + 85 * rnd() + 40 * t); } }
  else {
  const col = (x, y0, y1, w) => { for (let k = 0; k < 7; k++) { const t = k / 6 - 0.5; g.strokeStyle = `rgb(${[0, 1, 2].map(() => 120 + 75 * Math.sin(k * 2.4) - 40 * Math.abs(t)).join(',')})`; g.lineWidth = w / 5; g.beginPath(); g.moveTo(x + t * w * 0.85, y1); g.lineTo(x + t * w * 0.85, y0); g.stroke(); } };
  col(128, 22, 254, 40); col(76, 88, 165, 24); col(184, 66, 150, 24); g.strokeStyle = 'rgb(120,120,120)'; g.lineWidth = 22; g.beginPath(); g.moveTo(76, 165); g.lineTo(128, 182); g.moveTo(184, 150); g.lineTo(128, 170); g.stroke(); }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.premultiplyAlpha = false;
  return t;
}

const TREE_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aPos; attribute vec4 aTint; varying vec2 vUvT,vLocal; varying vec3 vTint,vRight,vUp; varying float vSun; uniform float uRange;
void main(){
  vec3 base=(modelViewMatrix*vec4(aPos.xyz,1.)).xyz*mat3(viewMatrix); float d=length(base);
  float s=aPos.w*smoothstep(uRange,uRange*.8,d); vec3 v=base/max(d,.1);
  vec3 r=normalize(vec3(-v.z,0.,v.x)),u=normalize(mix(vec3(0.,1.,0.),cross(r,v),smoothstep(.25,.9,abs(v.y))*.85)); if(u.y<0.)u=-u;
  float k=aTint.w,w=k<.5?.5:k<1.5?.5:k<2.5?.62:.42; vec2 q=position.xy;
  vec3 p=base+(r*q.x*w*2.+u*q.y)*s; vRight=r; vUp=u; vLocal=vec2(q.x*2.,q.y*2.-1.);
  vUvT=vec2((q.x+.5+k)/4.,q.y); vTint=aTint.rgb;
  vec4 mv=vec4(mat3(viewMatrix)*p,1.); gl_Position=s<.05?vec4(2.,2.,2.,1.):place(mv,0.);
}`;
const TREE_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vTint,vRight,vUp; varying vec2 vUvT,vLocal; uniform sampler2D uAtlas;
void main(){
  vec4 t=texture(uAtlas,vUvT); float D=length(vRel);
  float a=clamp((t.a*(1.+min(D/900.,1.3))-.42)/max(fwidth(t.a),.08)+.5,0.,1.); if(a<.03)discard;
  vec3 n=normalize(vRight*vLocal.x*.9+vUp*(vLocal.y*.9+.25)-vRel/D*.7);
  float sun=cloudShadow(vRel),tr=pow(max(dot(vRel/D,uSunDir),0.),4.)*.35;
  vec3 alb=vTint*(t.r*1.9);
  vec3 L=shade(alb,n,.55+.45*vUvT.y,sun,vRel)+alb*.3183*uSunCol*sun*(tr+.10);
  gl_FragColor=vec4(aerial(L,vRel),a);
}`;

const HOUSE_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aPos,aBox,aWall; attribute vec3 aRoof; varying vec3 vN,vWall,vRoof,vBox,vL; varying float vKind;
void main(){
  float c=cos(aPos.w),s=sin(aPos.w); vec3 q=position*aBox.xyz; q.y+=position.y<.5?-3.:0.;
  vec3 p=vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c)+aPos.xyz; vN=vec3(normal.x*c-normal.z*s,normal.y,normal.x*s+normal.z*c);
  vWall=aWall.rgb; vRoof=aRoof; vBox=aBox.xyz; vL=vec3(position.x*aBox.x,position.y*aBox.y,position.z*aBox.z); vKind=aWall.w;
  gl_Position=place(modelViewMatrix*vec4(p,1.),0.);
}`;
const HOUSE_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vN,vWall,vRoof,vBox,vL; varying float vKind;
float hh(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
void main(){
  float D=length(vRel); vec3 n=normalize(vN),alb; vec3 glow=vec3(0.); float gl=0.;
  float id=hh(floor(vWall*97.)+floor(vBox*13.));
  if(n.y>.5){ alb=vRoof*(.88+.24*fract(sin(dot(floor(vL.xz*1.3),vec2(12.9,78.2)))*43758.5)*exp(-D/300.)); vec2 e=vBox.xz*.5-abs(vL.xz); alb*=mix(1.,.7,step(min(e.x,e.y),.3)*exp(-D/600.)); }
  else{
    alb=vWall; float u=abs(n.x)>abs(n.z)*1.?vL.z:vL.x; if(abs(vL.x)>=vBox.x*.499)u=vL.z; else u=vL.x;
    bool big=vKind>.5; float fw=big?4.:3.4,fh=vKind>1.5?30.:(big?4.2:3.1); vec2 q=vec2(u/fw+50.5,vL.y/fh),f=fract(q),i=floor(q);
    float win=step(.24,f.x)*step(f.x,.76)*step(.34,f.y)*step(f.y,.80); if(vKind>2.5)win=step(.12,f.y);          // glazed cab of the tower
    else if(vKind>1.5)win=0.; else if(big)win=step(.04,f.x)*step(.16,f.y)*step(f.y,.86);
    win*=step(vL.y,vBox.y-.5); float far=exp(-D/1500.); win=mix(.2,win,far);
    alb=mix(alb*(.9+.1*smoothstep(0.,1.5,vL.y)),vec3(.03,.04,.05),win); gl=win;
    float on=step(.55,hh(vec3(i,floor(id*50.)))); glow=uNight*win*mix(.35,on,far)*mix(vec3(1.,.66,.32),vec3(.95,.95,.85),step(.7,id))*.011;
  }
  float sun=cloudShadow(vRel); vec3 L=shade(alb,n,.75+.25*smoothstep(0.,4.,vL.y),sun,vRel)+glow;
  if(gl>.5){vec3 r=reflect(vRel/D,n); r.y=abs(r.y); L+=skyAt(r)*.10;}
  gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;

const WALLS = [[0.52, 0.47, 0.39], [0.46, 0.36, 0.26], [0.56, 0.53, 0.48], [0.4, 0.24, 0.16], [0.5, 0.42, 0.3], [0.34, 0.33, 0.31], [0.3, 0.17, 0.11]];

export class Scenery {
  constructor(catalog) {
    this.alps = catalog.cover[0]?.flora === 'alpes'; this.region = catalog.region; this.snow = 1e5;
    this.cat = catalog; this.group = new THREE.Group(); this.cells = new Map(); this.range = 3600; this.density = 1;
    this.quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const ix = this.box.index.array; this.box.setIndex([...ix].filter((_, i) => Math.floor(i / 6) !== 3));   // no underside
    this.uRange = { value: this.range };
    this.treeMat = new THREE.ShaderMaterial({ vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, uniforms: { ...U, uAtlas: { value: treeAtlas(this.alps) }, uRange: this.uRange }, toneMapped: false, alphaToCoverage: true, side: THREE.DoubleSide });
    // with coverage, the alpha of a tree is 1: read back as a distance, 1 km, which suits plants drawn within 4 km
    this.houseMat = new THREE.ShaderMaterial({ vertexShader: HOUSE_VERT, fragmentShader: HOUSE_FRAG, uniforms: U, toneMapped: false });
    this.fixed();
  }
  instanced(base, attrs, count) {
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('normal', base.attributes.normal);
    for (const [k, [a, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n));
    g.instanceCount = count; return g;
  }
  houses(list, ox, oz, oy) {
    const P = [], B = [], W = [], R = [];
    for (const h of list) { P.push(h.x - ox, h.y - oy, h.z - oz, h.rot); B.push(h.w, h.h, h.d, 0); W.push(...h.wall, h.kind ?? 0); R.push(...h.roof); }
    const m = new THREE.Mesh(this.instanced(this.box, { aPos: [P, 4], aBox: [B, 4], aWall: [W, 4], aRoof: [R, 3] }, list.length), this.houseMat);
    m.position.set(ox, oy, oz); m.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(CELL / 2, 20, CELL / 2), CELL); return m;
  }
  fixed() {   // airport buildings, from the airport file
    for (const ap of this.cat.airports) if (ap.buildings) {
      const list = [];
      for (const b of ap.buildings) {
        const x = toX(b.c[0]), z = toZ(b.c[1]), y = this.cat.height(x, z), rot = (b.hdg) * Math.PI / 180, w = b.w, d = b.d;
        if (b.kind === 'tower') { list.push({ x, y, z, rot, w: 6, d: 6, h: b.h - 5, wall: [0.5, 0.48, 0.44], roof: [0.3, 0.3, 0.3], kind: 2 }, { x, y: y + b.h - 5, z, rot, w, d, h: 4, wall: [0.3, 0.3, 0.3], roof: [0.25, 0.25, 0.26], kind: 3 }); }
        else list.push({ x, y, z, rot, w, d, h: b.h, wall: b.kind === 'terminal' ? [0.55, 0.53, 0.5] : [0.4, 0.42, 0.44], roof: b.kind === 'terminal' ? [0.5, 0.5, 0.49] : [0.36, 0.37, 0.38], kind: b.kind === 'terminal' ? 1 : 2 });
      }
      const m = this.houses(list, list[0].x, list[0].z, list[0].y); m.geometry.boundingSphere.radius = 900; this.group.add(m);
    }
  }
  clear(x, z, side = 70) {     // nothing grows on a runway strip
    for (const p of this.cat.pads) { const dx = x - p.x, dz = z - p.z, a = dx * p.ux + dz * p.uz, c = Math.abs(dx * -p.uz + dz * p.ux); if (a > -420 && a < p.len + 420 && c < p.half + side) return false; }
    return !this.cat.occupied(x, z);
  }
  build(cx, cz) {
    const c = this.cat, ox = cx * CELL, oz = cz * CELL, oy = c.height(ox + CELL / 2, oz + CELL / 2), P = [], T = [], H = [], col = [0, 0, 0], step = 16 / Math.sqrt(this.density), n = Math.floor(CELL / step);
    const [town, tall] = this.region.towns.map(([lo, la, h]) => [Math.hypot(ox - toX(lo), oz - toZ(la)), h]).sort((a, b) => a[0] - b[0])[0], A = this.alps, dryX = this.region.dryWestOf == null ? -1e9 : toX(this.region.dryWestOf);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = cx * 64 + i, gz = cz * 64 + j, r = hash(gx, gz, 1), x = ox + (i + hash(gx, gz, 2)) * step, z = oz + (j + hash(gx, gz, 3)) * step;
      const k = c.coverAt(x, z); if (!k || k >= 7) continue;
      let p = A && k === 6 ? 0.02 : k === 1 ? 0.92 : k === 2 ? 0.45 : k === 3 ? 0.05 : k === 4 ? 0.006 : k === 5 ? 0.16 : k === 6 ? 0.14 : 0; if (r > p || !this.clear(x, z)) continue;
      const y = c.height(x, z), dry = smooth(1500, 2300, y) * (x < dryX ? 1 : 0.2), q = hash(gx, gz, 4); c.colorAt(x, z, col);
      let kind = 0, s = 7 + 7 * q;
      if (A) { if (y > 2150) continue; const fir = k === 1 && q < 0.12 + 0.88 * smooth(450, 1250, y); kind = k === 2 || k === 6 ? 2 : fir ? 3 : 0; s = kind === 2 ? 1 + 2 * q : (fir ? 13 : 8) + 11 * hash(gx, gz, 5); s *= 1 - 0.55 * smooth(1500, 2100, y); }
      else if (k === 2 || k === 6) { kind = 2; s = 1.3 + 2.2 * q; if (y > 2000 && y < 3400 && dry > 0.5 && q > 0.55) { kind = 3; s = 3 + 4.5 * hash(gx, gz, 5); } }
      else if (k === 1) { if (y > 1900) s *= 0.6; if (q > 0.93 && y < 1500) { kind = 1; s = 17 + 9 * hash(gx, gz, 6); } }
      else if (k === 3 || k === 4) { kind = q > 0.7 ? 1 : 0; s = kind ? 14 + 8 * q : 5 + 5 * q; }
      else { s = 4 + 5 * q; }
      const l = 0.75 + 0.5 * hash(gx, gz, 7), g = (col[1] * 0.3558 + 0.02) * 0.9;
      const white = smooth(this.snow - 100, this.snow + 400, y), tint = A && kind === 3 ? [clamp(g * 0.45, 0.014, 0.04), clamp(g * 0.72, 0.024, 0.06), clamp(g * 0.4, 0.012, 0.034)] : A && kind === 0 && this.winter > 0.4 ? [0.075, 0.06, 0.045] : kind === 3 ? [0.10, 0.12, 0.06] : kind === 2 ? [col[0] * 0.25 + 0.045, col[1] * 0.25 + 0.05, col[2] * 0.14 + 0.02] : [clamp(g * 0.72, 0.022, 0.07), clamp(g * 1.06, 0.036, 0.095), clamp(g * 0.42, 0.012, 0.04)];
      if (white > 0) for (let c3 = 0; c3 < 3; c3++) tint[c3] += white * (0.17 + 0.25 * hash(gx, gz, 8) * (kind === 2 ? 2 : 1) - tint[c3] * 0.4);
      P.push(x - ox, y - oy - 0.15, z - oz, s); T.push(tint[0] * l, tint[1] * l, tint[2] * l, kind);
    }
    // houses on a street grid
    const a = -0.07, ca = Math.cos(a), sa = Math.sin(a), lot = 13.2, B = 106;
    const m = Math.floor(CELL / lot);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const px = ox + (i + 0.5) * lot, pz = oz + (j + 0.5) * lot, u = Math.round((px * ca + pz * sa) / lot), v = Math.round((-px * sa + pz * ca) / lot), U0 = u * lot, V0 = v * lot;
      const fu = ((U0 % B) + B) % B, fv = ((V0 % B) + B) % B; if (fu < 15 || fv < 15) continue;
      const x = U0 * ca - V0 * sa, z = U0 * sa + V0 * ca; if (c.coverAt(x, z) !== 5 || hash(u, v, 11) > 0.86 || !this.clear(x, z, 260)) continue;
      c.colorAt(x, z, col); const core = smooth(1600, 300, town + 900 * (hash(u >> 3, v >> 3, 15) - 0.5)), q = hash(u, v, 12);
      const h = core > 0.2 && q > 0.72 ? 9 + tall * core * hash(u, v, 13) : 2.9 + (q > 0.72 ? 3 : 0) + q * 0.9, e = (col[0] + col[1] + col[2]) / 3;
      const tile = hash(u, v, 14), rf = tile > 0.62 ? [0.30, 0.13, 0.075] : tile > 0.3 ? [0.33, 0.32, 0.3] : [0.19, 0.18, 0.17], f = 0.55 + 0.9 * e;
      H.push({ x, z, y: c.height(x, z), rot: a, w: lot * (0.78 + 0.2 * q), d: lot * (0.72 + 0.26 * tile), h, wall: WALLS[hash(u, v, 16) * WALLS.length | 0], roof: rf.map((r) => r * f) });
    }
    const g = new THREE.Group(), N = P.length / 4;
    if (N) { const t = new THREE.Mesh(this.instanced(this.quad, { aPos: [P, 4], aTint: [T, 4] }, N), this.treeMat); t.position.set(ox, oy, oz); t.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(CELL / 2, 0, CELL / 2), CELL * 0.9); t.renderOrder = 5; g.add(t); }
    if (H.length) g.add(this.houses(H, ox, oz, oy));
    return g;
  }
  update(cam, budget = 1) {
    const agl = cam.y - this.cat.height(cam.x, cam.z), R = agl > 3500 ? 0 : this.range, r = Math.ceil(R / CELL), cx = Math.floor(cam.x / CELL), cz = Math.floor(cam.z / CELL); this.uRange.value = this.range;
    this.frame = (this.frame ?? 0) + 1; let left = budget, pending = 0;
    if (!this.ring || this.ringR !== r) { this.ringR = r; this.ring = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.hypot(i, j) * CELL < R + CELL * 0.5) this.ring.push([i, j]); this.ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)); }
    for (const [i, j] of this.ring) {
      const k = (cx + i) + ',' + (cz + j); let e = this.cells.get(k);
      if (!e) { if (left <= 0) { pending++; continue; } left--; e = { g: this.build(cx + i, cz + j) }; this.cells.set(k, e); this.group.add(e.g); }
      e.used = this.frame;
    }
    for (const [k, e] of this.cells) if (e.used < this.frame - 120) { this.group.remove(e.g); e.g.children.forEach((m) => m.geometry.dispose()); this.cells.delete(k); }
    return pending;
  }
  dispose() { this.reset(); this.treeMat.uniforms.uAtlas.value.dispose(); this.treeMat.dispose(); this.houseMat.dispose(); }
  /** Snow line and winter change the trees: start again once they have moved enough */
  season(line, winter) { if (Math.abs(line - this.snow) < 120 && Math.abs(winter - (this.winter ?? 0)) < 0.2) return; this.snow = line; this.winter = winter; if (this.alps) this.reset(); }
  reset() { for (const e of this.cells.values()) { this.group.remove(e.g); e.g.children.forEach((m) => m.geometry.dispose()); } this.cells.clear(); }
}
