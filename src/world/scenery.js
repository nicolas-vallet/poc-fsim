// Scenery made from the land cover: trees, cacti and houses, placed by a fixed hash so that the same
// place always looks the same. Cells are built around the aeroplane and dropped behind it.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { CAST } from './shadows.js';
import { plantAtlas, WIDTH } from './plants.js';
import { hash, toX, toZ, clamp, smooth } from '../geo.js';

const CELL = 512;
/** Street grid of towns: angle in radians, block in metres (eight lots). terrain.js paints the streets on it. */
export const GRID = { a: -0.07, block: 105.6, lot: 13.2 };
const K = { broad: 0, euca: 1, shrub: 2, cardon: 3, spruce: 4, larch: 5, tipa: 6, poplar: 7, pine: 8, cypress: 9, olive: 10, palm: 11 };

const PLANT = /* glsl */`
attribute vec4 aPos,aTint; varying vec2 vUvT; uniform float uRange;
const float WIDE[12]=float[12](${WIDTH.map((w) => w.toFixed(3)).join(',')});
vec2 corner(float kind,vec2 q,float flip){ float w=WIDE[int(kind+.5)]; vUvT=vec2((mod(kind+.01,4.)-fract(kind+.01)+.5+(flip>.5?-q.x:q.x)*.992)/4.,(2.-floor((kind+.01)/4.)+clamp(q.y,.004,.996))/3.); return vec2(q.x*w,q.y); }
`;
const TREE_VERT = /* glsl */`
${VERT_HEAD}
${PLANT}
varying vec3 vTint,vRight,vUp; varying float vFlip,vKind,vGround;
void main(){
  vec3 base=(modelViewMatrix*vec4(aPos.xyz,1.)).xyz*mat3(viewMatrix); float d=length(base);
  float s=aPos.w*smoothstep(uRange,uRange*.8,d); vec3 v=base/max(d,.1);
  vec3 r=normalize(vec3(-v.z,0.,v.x)),u=normalize(mix(vec3(0.,1.,0.),cross(r,v),smoothstep(.25,.9,abs(v.y))*.85)); if(u.y<0.)u=-u;
  float kind=floor(aTint.w),h=fract(aPos.x*7.31+aPos.z*3.17); vFlip=step(.5,h); vKind=kind; vec2 q=corner(kind,position.xy,vFlip);
  vec3 p=base+(r*q.x+u*q.y)*s; vRight=r; vUp=u; vTint=aTint.rgb; vGround=q.y*s;
  vec4 mv=vec4(mat3(viewMatrix)*p,1.); gl_Position=s<.05?vec4(2.,2.,2.,1.):place(mv,0.);
}`;
const TREE_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vTint,vRight,vUp; varying vec2 vUvT; varying float vFlip,vKind,vGround; uniform sampler2D uAtlas;
void main(){
  vec4 t=texture(uAtlas,vUvT); float D=length(vRel); vec3 v=vRel/D;
  float a=clamp((t.a*(1.+min(D/700.,1.3))-.42)/max(fwidth(t.a),.08)+.5,0.,1.); if(a<.03)discard;
  vec2 q=(t.rg*255.-128.)/127.; if(vFlip>.5)q.x=-q.x; float nz=sqrt(max(0.,1.-dot(q,q))); vec3 n=normalize(vRight*q.x+vUp*q.y-cross(vUp,vRight)*(dot(cross(vUp,vRight),v)>0.?1.:-1.)*nz);
  float wood=1.-smoothstep(.17,.24,t.b),ao=mix(t.b,.6,wood);
  float sun=cloudShadow(vRel)*castShadow(vRel+uSunDir*(1.2+.9*min(vGround,5.)),vec3(0.,1.,0.))*smoothstep(.12,.62,ao);
  vec3 alb=mix(vTint*(.75+.5*t.b),vec3(.075,.058,.042),wood);
  float back=max(0.,-dot(n,uSunDir))*.55+pow(max(dot(v,uSunDir),0.),6.)*.5; if(vKind>2.5&&vKind<3.5)back=0.;
  vec3 L=shade(alb,n,ao*(.45+.55*smoothstep(0.,4.,vGround)),sun,vRel)+alb*vec3(1.25,1.2,.55)*.3183*uSunCol*sun*back*(1.-wood);
  L+=uSunCol*sun*pow(max(dot(reflect(v,n),uSunDir),0.),10.)*.004*(1.-wood);
  gl_FragColor=vec4(aerial(L,vRel),a);
}`;
// the same plants seen from the sun
const TREE_CAST_VERT = /* glsl */`
${PLANT}
uniform vec3 uSunDir;
void main(){
  vec3 r=normalize(vec3(-uSunDir.z,0.,uSunDir.x)),u=normalize(mix(vec3(0.,1.,0.),cross(uSunDir,r),smoothstep(.25,.9,uSunDir.y)*.8)); if(u.y<0.)u=-u;
  float h=fract(aPos.x*7.31+aPos.z*3.17); vec2 q=corner(floor(aTint.w),position.xy,step(.5,h));
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(aPos.xyz,1.)+vec4(mat3(viewMatrix)*(r*q.x+u*q.y)*aPos.w,0.));
}`;
const TREE_CAST_FRAG = 'varying vec2 vUvT;uniform sampler2D uAtlas;void main(){if(texture(uAtlas,vUvT).a<.4)discard;gl_FragColor=vec4(1.);}';

// one house: four walls, two gables, two slopes. position.y: 0 ground, 1 eaves, 2 ridge; a flat roof has its ridge at the eaves
function houseGeometry() {
  const P = [], N = [], f = (n, ...v) => { const t = v.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]; for (const i of t) { P.push(...v[i]); N.push(...n); } }, a = 0.5;
  f([0, 0, 1], [-a, 0, a], [a, 0, a], [a, 1, a], [-a, 1, a]); f([0, 0, -1], [a, 0, -a], [-a, 0, -a], [-a, 1, -a], [a, 1, -a]);
  f([1, 0, 0], [a, 0, a], [a, 0, -a], [a, 1, -a], [a, 1, a]); f([-1, 0, 0], [-a, 0, -a], [-a, 0, a], [-a, 1, a], [-a, 1, -a]);
  f([1, 0, 0], [a, 1, a], [a, 1, -a], [a, 2, 0]); f([-1, 0, 0], [-a, 1, -a], [-a, 1, a], [-a, 2, 0]);
  f([0, 1, 1], [-a, 1, a], [a, 1, a], [a, 2, 0], [-a, 2, 0]); f([0, 1, -1], [a, 1, -a], [-a, 1, -a], [-a, 2, 0], [a, 2, 0]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(P.map((_, i) => i).slice(0, P.length / 3)); return g;
}
const HOUSE = /* glsl */`
attribute vec4 aPos,aBox;
vec3 house(vec3 p,bool roof){ vec3 q=vec3(p.x*aBox.x,min(p.y,1.)*aBox.y+max(p.y-1.,0.)*aBox.w,p.z*aBox.z); if(p.y<.5)q.y-=3.;
  if(roof&&aBox.w>.05){ float o=aBox.w>2.6?.75:.35; q.x+=sign(p.x)*o; if(p.y<1.5){q.z+=sign(p.z)*o; q.y-=o*aBox.w/(aBox.z*.5);} q.y+=.12; } return q; }
vec3 turn(vec3 q){ float c=cos(aPos.w),s=sin(aPos.w); return vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c); }
`;
const HOUSE_VERT = /* glsl */`
${VERT_HEAD}
${HOUSE}
attribute vec4 aWall; attribute vec3 aRoof; varying vec3 vN,vWall,vRoof,vL; varying vec4 vBox; varying float vKind,vIsRoof;
void main(){
  bool roof=normal.y>.5; vec3 q=house(position,roof),n=roof?normalize(vec3(0.,aBox.z*.5,normal.z*aBox.w)):normal; vL=q; vIsRoof=roof?1.:0.;
  vN=turn(n); vWall=aWall.rgb; vRoof=aRoof; vBox=aBox; vKind=aWall.w; gl_Position=place(modelViewMatrix*vec4(turn(q)+aPos.xyz,1.),0.);
}`;
const HOUSE_CAST_VERT = `${HOUSE} void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(turn(house(position,normal.y>.5))+aPos.xyz,1.); }`;
const HOUSE_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vN,vWall,vRoof,vL; varying vec4 vBox; varying float vKind,vIsRoof;
float hh(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(vec3(i,1.)),hh(vec3(i+vec2(1.,0.),1.)),f.x),mix(hh(vec3(i+vec2(0.,1.),1.)),hh(vec3(i+1.,1.)),f.x),f.y);}
void main(){
  float D=length(vRel); vec3 v=vRel/D,n=normalize(vN),alb; vec3 glow=vec3(0.); float gl=0.,far=exp(-D/1500.),ao=1.,px=max(fwidth(vL.x)+fwidth(vL.z),.001);
  float id=hh(floor(vWall*97.)+floor(vBox.xyz*13.)); bool big=vKind>.5;
  if(vIsRoof>.5){
    float st=vn(vL.xz*.7+id*50.),sl=abs(vL.z)*1.25; alb=vRoof*(.72+.5*st);
    if(vBox.w>.05){ float c=abs(fract(vL.x/.26)-.5)*2.,r=fract(sl/.36); alb*=1.-(.30*smoothstep(.55,1.,c)+.28*smoothstep(.85,1.,r))*smoothstep(.25,.06,px); alb*=.90+.2*hh(floor(vec3(vL.x/.26,sl/.36,id*9.)))*smoothstep(.3,.1,px)+.0; alb*=1.-.3*smoothstep(.25,.0,abs(vL.z)); }
    else { vec2 e=vBox.xz*.5-abs(vL.xz); alb*=mix(1.,.62,smoothstep(.35,.25,min(e.x,e.y))*far); alb*=1.-.22*step(.94,fract(vL.x/2.4))*smoothstep(.4,.1,px);      // parapet, sheets
      if(!big&&id>.35){ vec2 t=vL.xz-(vec2(id,fract(id*7.3))-.5)*vBox.xz*.5; float q=length(t); alb=mix(alb,vec3(.03,.032,.036)+.14*smoothstep(.5,.2,q),smoothstep(.75,.65,q)*far); } }       // water tank
  } else {
    alb=vWall*(.95+.3*(vn(vec2(vL.x+vL.z,vL.y)*.6+id*30.)-.5)*smoothstep(1.2,.3,px)); float u=abs(abs(vL.x)-vBox.x*.5)<.02?vL.z:vL.x,fw=big?4.:3.3,fh=vKind>1.5?30.:(big?4.2:2.9); vec2 q=vec2(u/fw+50.5,vL.y/fh),f=fract(q),i=floor(q);
    vec2 w0=vec2(.27,.34),w1=vec2(.73,.80); if(vKind>2.5){w0=vec2(.02,.12);w1=vec2(.98,1.);}else if(big){w0=vec2(.04,.16);w1=vec2(.96,.86);}
    vec2 aa=vec2(px/fw,px/fh)+1e-4,e=smoothstep(w0-aa,w0+aa,f)*smoothstep(w1+aa,w1-aa,f); float win=e.x*e.y; if(vKind>1.5&&vKind<2.5)win=0.;
    vec2 e2=smoothstep(w0-.05-aa,w0-.05+aa,f)*smoothstep(w1+.05+aa,w1+.05-aa,f); float frame=e2.x*e2.y-win; if(vKind>1.5&&vKind<2.5)frame=0.;
    if(!big&&i.y<.5&&hh(vec3(i.x,id,3.))>.72){ vec2 d=smoothstep(vec2(.34,-.1),vec2(.35,-.1)+aa,f)*smoothstep(vec2(.66,.74)+aa,vec2(.66,.74),f); win=0.; frame=0.; alb=mix(alb,vec3(.10,.065,.04)*(1.+id),d.x*d.y); }     // doors
    float in_=step(vL.y,vBox.y-.35); win*=in_; frame*=in_; win=mix(.2,win,far);
    alb*=.62+.38*smoothstep(-.1,1.1,vL.y); ao=.72+.28*smoothstep(0.,3.,vL.y); alb=mix(alb,vec3(.42),clamp(frame,0.,1.)*.7*far); alb=mix(alb,vec3(.025,.03,.035),win); gl=win; if(vKind<2.5)ao*=1.-.35*smoothstep(.6,0.,vBox.y-vL.y)*step(.05,vBox.w);
    if(vKind>1.5&&vKind<2.5)alb*=1.-.18*smoothstep(.35,.5,abs(fract(u/.9)-.5))*far;                   // ribbed cladding
    float on=step(.55,hh(vec3(i,floor(id*50.)))); glow=uNight*win*mix(.35,on,far)*mix(vec3(1.,.66,.32),vec3(.95,.95,.85),step(.7,id))*.011;
  }
  float sun=cloudShadow(vRel)*castShadow(vRel,n); vec3 L=shade(alb,n,ao,sun,vRel)+glow;
  if(gl>.3){vec3 r=reflect(v,n); r.y=abs(r.y); float F=.05+.95*pow(1.-max(dot(-v,n),0.),5.); L+=gl*(skyAt(r)*F+uSunCol*sun*pow(max(dot(r,uSunDir),0.),600.)*F*60.);}
  else if(vIsRoof>.5&&vBox.w<.05)L+=uSunCol*sun*pow(max(dot(reflect(v,n),uSunDir),0.),18.)*.004;
  gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;

// a building of the survey, with its true outline: walls and a flat roof, lit and dressed by the same painter as the houses
const BLOCK_VERT = /* glsl */`
${VERT_HEAD}
attribute vec3 aL,aWall,aRoof; attribute vec2 aHigh; varying vec3 vN,vWall,vRoof,vL; varying vec4 vBox; varying float vKind,vIsRoof;
void main(){ vL=aL; vN=normal; vWall=aWall; vRoof=aRoof; vBox=vec4(9000.,aHigh.x,9000.,0.); vKind=aHigh.y; vIsRoof=normal.y>.5?1.:0.; gl_Position=place(modelViewMatrix*vec4(position,1.),0.); }`;
const WALLS = { provence: [[0.60, 0.47, 0.31], [0.62, 0.54, 0.41], [0.58, 0.40, 0.27], [0.64, 0.58, 0.48], [0.55, 0.36, 0.25], [0.60, 0.50, 0.33]], corse: [[0.50, 0.46, 0.39], [0.60, 0.52, 0.40], [0.42, 0.39, 0.34], [0.62, 0.56, 0.46], [0.56, 0.42, 0.30]], andes: [[0.52, 0.47, 0.39], [0.46, 0.36, 0.26], [0.56, 0.53, 0.48], [0.4, 0.24, 0.16], [0.5, 0.42, 0.3], [0.34, 0.33, 0.31], [0.3, 0.17, 0.11]], alpes: [[0.60, 0.57, 0.51], [0.55, 0.49, 0.40], [0.62, 0.60, 0.56], [0.20, 0.12, 0.07], [0.26, 0.16, 0.09], [0.48, 0.45, 0.41]] };

export class Scenery {
  constructor(catalog) {
    this.alps = catalog.cover[0]?.flora !== 'andes'; this.snow = 1e5; this.winter = 0;
    this.cat = catalog; this.group = new THREE.Group(); this.cells = new Map(); this.range = 3600; this.density = 1;
    this.quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); this.box = houseGeometry();
    this.uRange = { value: this.range }; const atlas = { value: plantAtlas() }, mat = (vertexShader, fragmentShader, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, toneMapped: false, ...o });
    this.treeMat = mat(TREE_VERT, TREE_FRAG, { ...U, uAtlas: atlas, uRange: this.uRange }, { alphaToCoverage: true, side: THREE.DoubleSide });
    // with coverage, the alpha of a tree is 1: read back as a distance, 1 km, which suits plants drawn within 4 km
    this.houseMat = mat(HOUSE_VERT, HOUSE_FRAG, U); this.treeCast = mat(TREE_CAST_VERT, TREE_CAST_FRAG, { uAtlas: atlas, uSunDir: U.uSunDir, uRange: this.uRange }, { side: THREE.DoubleSide }); this.houseCast = mat(HOUSE_CAST_VERT, 'void main(){gl_FragColor=vec4(1.);}', {}, { side: THREE.DoubleSide });
    this.built = new Map();
  }
  instanced(base, attrs, count) {
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('normal', base.attributes.normal);
    for (const [k, [a, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a), n));
    g.instanceCount = count; return g;
  }
  /** A mesh, and the same seen from the sun */
  both(geo, mat, cast, x, y, z) { const m = new THREE.Mesh(geo, mat), c = new THREE.Mesh(geo, cast); c.layers.set(CAST); m.add(c); m.position.set(x, y, z); return m; }
  houses(list, ox, oz, oy) {
    const P = [], B = [], W = [], R = [];
    for (const h of list) { P.push(h.x - ox, h.y - oy, h.z - oz, h.rot); B.push(h.w, h.h, h.d, h.ridge ?? 0); W.push(...h.wall, h.kind ?? 0); R.push(...h.roof); }
    const g = this.instanced(this.box, { aPos: [P, 4], aBox: [B, 4], aWall: [W, 4], aRoof: [R, 3] }, list.length); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(CELL / 2, 20, CELL / 2), CELL); return this.both(g, this.houseMat, this.houseCast, ox, oy, oz);
  }
  /** Airport buildings, from the airport file, where the ground is known (ready). One airport at a time if `slow` */
  settle(ready, slow) {
    for (const ap of this.cat.airports) { const on = ready(ap), b = this.built.get(ap); if (!ap.buildings || on === !!b) continue; if (b) { for (const m of b) { this.group.remove(m); m.geometry.dispose(); } this.built.delete(ap); } else { const l = this.fixed(ap); this.built.set(ap, l); if (l.length) this.group.add(...l); } if (slow) return true; } return false;
  }
  /** Ground that has changed: plants and houses stand on it */
  touch(groups) { for (const [k, e] of this.cells) { const [i, j] = k.split(',').map((v) => v * CELL); if (groups.some((g) => g.list.some((s) => s.touches(i, j, i + CELL, j + CELL)))) { this.group.remove(e.g); e.g.children.forEach((m) => m.geometry.dispose()); this.cells.delete(k); } } }
  fixed(ap) {
    const made = []; {
      const list = [], out = ap.buildings.filter((b) => b.ring); if (out.length) made.push(this.blocks(out));
      for (const b of ap.buildings) if (!b.ring) {
        const x = toX(b.c[0]), z = toZ(b.c[1]), y = this.cat.height(x, z), rot = (b.hdg) * Math.PI / 180, w = b.w, d = b.d;
        if (b.kind === 'tower') { list.push({ x, y, z, rot, w: 6, d: 6, h: b.h - 5, wall: [0.5, 0.48, 0.44], roof: [0.3, 0.3, 0.3], kind: 2 }, { x, y: y + b.h - 5, z, rot, w, d, h: 4, wall: [0.3, 0.3, 0.3], roof: [0.25, 0.25, 0.26], kind: 3 }); }
        else list.push({ x, y, z, rot, w, d, h: b.h, wall: b.kind === 'terminal' ? [0.55, 0.53, 0.5] : [0.4, 0.42, 0.44], roof: b.kind === 'terminal' ? [0.5, 0.5, 0.49] : [0.36, 0.37, 0.38], kind: b.kind === 'terminal' ? 1 : 2 });
      }
      if (list.length) { const m = this.houses(list, list[0].x, list[0].z, list[0].y); m.geometry.boundingSphere.radius = 900; made.push(m); }
    } return made;
  }
  blocks(list) {
    const P = [], N = [], L = [], W = [], R = [], H = [], I = [], ox = toX(list[0].ring[0][0]), oz = toZ(list[0].ring[0][1]), oy = this.cat.height(ox, oz);
    for (const b of list) {
      const rings = [b.ring, ...(b.holes ?? [])].map((r, k) => { let p = r.map(([a, c]) => new THREE.Vector2(toX(a), toZ(c))); if (p.length > 2 && p[0].distanceTo(p.at(-1)) < 0.05) p.pop(); if (THREE.ShapeUtils.isClockWise(p) !== (k > 0)) p.reverse(); return p; }).filter((p) => p.length > 2); if (!rings.length) continue;
      const c = rings[0].reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(rings[0].length), g = this.cat.height(c.x, c.y), area = Math.abs(THREE.ShapeUtils.area(rings[0])), h = b.h, q = hash(Math.round(c.x), Math.round(c.y), 41), small = b.kind === 'terminal' && area < 500 && h < 10;
      const wall = small ? WALLS.provence[q * 6 | 0] : b.kind === 'terminal' ? [0.52 + 0.1 * q, 0.51 + 0.1 * q, 0.49 + 0.09 * q] : b.kind === 'tower' ? [0.55, 0.54, 0.5] : [0.38 + 0.16 * q, 0.40 + 0.15 * q, 0.42 + 0.15 * q], roof = small ? [0.34, 0.18, 0.11] : [0.33 + 0.22 * q, 0.33 + 0.22 * q, 0.33 + 0.21 * q];
      const put = (x, y, z, n, l, col, hi, kind) => { P.push(x - ox, y - oy, z - oz); N.push(...n); L.push(...l); W.push(...col); R.push(...roof); H.push(hi, kind); return P.length / 3 - 1; };
      const shell = (rs, y0, y1, kind, col) => {
        for (const r of rs) { let s = 0; r.forEach((p, i) => { const e = r[(i + 1) % r.length], d = p.distanceTo(e); if (d < 0.05) return; const n = [(e.y - p.y) / d, 0, -(e.x - p.x) / d], k = [[p, s, y0 - 3], [e, s + d, y0 - 3], [e, s + d, y1], [p, s, y1]].map(([v, u, y]) => put(v.x, y, v.y, n, [u, y - y0, 0], col, y1 - y0, kind)); I.push(k[0], k[2], k[1], k[0], k[3], k[2]); s += d; }); }
        const all = rs.flat(), at = all.map((v) => put(v.x, y1, v.y, [0, 1, 0], [v.x - c.x, y1 - y0, v.y - c.y], col, y1 - y0, kind)); for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(rs[0], rs.slice(1))) I.push(at[i], at[k], at[j]);
      };
      if (b.kind === 'tower') { const w = (k) => [rings[0].map((p) => p.clone().sub(c).multiplyScalar(k).add(c))]; shell(w(0.7), g, g + h - 4.5, 2, wall); shell(w(1), g + h - 4.5, g + h, 3, [0.3, 0.3, 0.3]); } else shell(rings, g, g + h, small ? 0 : b.kind === 'terminal' ? 1 : 2, wall);
    }
    const g = new THREE.BufferGeometry(), at = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); at('position', P, 3); at('normal', N, 3); at('aL', L, 3); at('aWall', W, 3); at('aRoof', R, 3); at('aHigh', H, 2); g.setIndex(I); g.computeBoundingSphere();
    this.blockMat ??= new THREE.ShaderMaterial({ vertexShader: BLOCK_VERT, fragmentShader: HOUSE_FRAG, uniforms: U, toneMapped: false, side: THREE.DoubleSide }); this.blockCast ??= new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.);}', side: THREE.DoubleSide });
    return this.both(g, this.blockMat, this.blockCast, ox, oy, oz);
  }
  clear(x, z, side = 70) {     // nothing grows on a runway strip
    for (const p of this.cat.pads) { const dx = x - p.x, dz = z - p.z, a = dx * p.ux + dz * p.uz, c = Math.abs(dx * -p.uz + dz * p.ux); if (a > -420 && a < p.len + 420 && c < p.half + side) return false; }
    return !this.cat.occupied(x, z);
  }
  /** What a region grows and builds: fields « flora » and « habitat » of its land-cover source */
  habitat(x, z) { let r = null; for (const s of this.cat.cover) if (!r || s.weight(x, z) > 0.5) r = s; return r; }
  /** Share of built ground within 500 m: the heart of a town has the tallest houses */
  core(x, z) { let n = 0; for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (this.cat.coverAt(x + i * 170, z + j * 170) === 5) n++; return smooth(40, 49, n); }
  plant(k, y, gx, gz, flora, dry, col) {
    const q = hash(gx, gz, 4), e = hash(gx, gz, 5), h = hash(gx, gz, 6); let kind = K.broad, s = 7 + 7 * q;
    if (flora === 'alpes') {
      if (k === 2) { kind = y > 1500 && q > 0.8 ? K.larch : K.shrub; s = kind === K.shrub ? 0.8 + 1.4 * e : 4 + 6 * e; }
      else if (k === 6) { kind = K.shrub; s = 0.5 + 0.8 * q; }
      else if (k === 1) { const c = smooth(450, 1050, y + 260 * (e - 0.5)); kind = q < c ? (h < smooth(1500, 2000, y) * 0.75 + 0.06 ? K.larch : K.spruce) : K.broad; s = kind === K.broad ? 9 + 11 * h : (14 + 16 * h) * (1 - 0.5 * smooth(1600, 2250, y)); }
      else { kind = q > 0.9 ? K.poplar : q > 0.75 && y > 600 ? K.spruce : K.broad; s = kind === K.poplar ? 16 + 9 * e : 5 + 8 * e; }
    } else if (flora !== 'andes') {      // the Mediterranean: pines, oaks and scrub below, beech and conifers above
      const isle = flora === 'corse', high = smooth(isle ? 800 : 750, isle ? 1250 : 1300, y + 300 * (e - 0.5));
      if (k === 2 || k === 6) { kind = K.shrub; s = k === 2 ? 1 + (isle ? 2.6 : 1.8) * e : 0.6 + 0.9 * q; if (k === 2 && q > 0.9 && y < 900) { kind = h > 0.5 ? K.broad : K.pine; s = 4 + 4 * e; } }
      else if (k === 1) { kind = q < high ? (isle ? (h < 0.75 ? K.pine : K.broad) : h < smooth(1400, 1900, y) * 0.7 ? K.larch : h < 0.72 ? K.spruce : K.broad) : h < (isle ? 0.28 : 0.5) ? K.pine : h > 0.975 ? K.cypress : K.broad; s = kind === K.broad ? 5 + 6 * e + 6 * high : (kind === K.pine ? 8 + 7 * e + (isle ? 12 * high : 0) : 12 + 12 * e) * (1 - 0.45 * smooth(1700, 2250, y)); }
      else if (k === 5) { kind = y > 700 ? K.broad : q > 0.84 ? K.palm : q > 0.66 ? K.cypress : q > 0.34 ? K.pine : K.broad; s = kind === K.palm ? 6 + 6 * e : kind === K.cypress ? 8 + 7 * e : 5 + 7 * e; if (y > 60 && kind === K.palm) kind = K.pine; }
      else if (y > 700) { kind = q > 0.85 ? K.poplar : K.broad; s = kind === K.poplar ? 14 + 8 * e : 5 + 7 * e; }
      else { kind = q > 0.9 ? K.cypress : q > 0.35 ? K.olive : q > 0.22 ? K.pine : K.broad; s = kind === K.cypress ? 9 + 8 * e : kind === K.olive ? 3.5 + 2.5 * e : 6 + 6 * e; }
    } else {
      if (k === 2 || k === 6) { kind = K.shrub; s = 1.3 + 2.2 * q; if (y > 2000 && y < 3400 && dry > 0.5 && q > 0.55) { kind = K.cardon; s = 3 + 4.5 * e; } }
      else if (k === 1) { kind = e > 0.72 ? K.tipa : K.broad; if (kind === K.tipa) s = 7 + 6 * q; if (y > 1900) s *= 0.6; if (q > 0.93 && y < 1500) { kind = K.euca; s = 17 + 9 * h; } }
      else if (k === 3 || k === 4) { kind = q > 0.86 ? K.poplar : q > 0.6 ? K.euca : K.broad; s = kind ? 13 + 9 * e : 5 + 5 * e; }
      else { kind = q > 0.9 ? K.poplar : q > 0.55 ? K.tipa : K.broad; s = kind === K.poplar ? 10 + 5 * e : 4 + 5 * e; }
    }
    if (flora === 'provence' && kind === K.pine && y > 650 + 200 * e) { kind = K.spruce; s *= 1.25; }      // the Scots pine, pointed, takes over from the umbrella pine
    const l = 0.72 + 0.56 * hash(gx, gz, 7), hue = hash(gx, gz, 8) - 0.5, g = (col[1] * 0.3558 + 0.02) * 0.95; let t;
    if (kind === K.cardon) t = [0.11, 0.13, 0.065];
    else if (kind === K.shrub) t = [col[0] * 0.25 + 0.04, col[1] * 0.25 + 0.042, col[2] * 0.14 + 0.018];
    else if (kind === K.spruce) t = [0.028, 0.050, 0.022]; else if (kind === K.larch) t = [0.062, 0.088, 0.030]; else if (kind === K.pine) t = [0.046 + 0.012 * hue, 0.070, 0.024]; else if (kind === K.cypress) t = [0.022, 0.040, 0.018]; else if (kind === K.olive) t = [0.092, 0.108, 0.070]; else if (kind === K.palm) t = [0.055, 0.078, 0.026];
    else t = [clamp(g * 0.80, 0.030, 0.072) * (1 + 0.5 * hue), clamp(g * 1.05, 0.040, 0.088), clamp(g * 0.40, 0.012, 0.034)];
    if (kind === K.euca) t = [t[0] * 0.95, t[1] * 0.92, t[2] * 1.5];
    if (flora !== 'andes') {
      if (this.bare > 0.4 * (y > 700 || flora === 'alpes' ? 1 : 9) && (kind === K.broad || kind === K.larch || kind === K.poplar)) t = kind === K.larch ? [0.085, 0.066, 0.042] : [0.075, 0.06, 0.045];      // bare in winter
      const white = smooth(this.snow - 100, this.snow + 400, y); if (white > 0) t = t.map((v, i) => v + white * ((0.05 + 0.11 * hash(gx, gz, 9)) * (kind === K.shrub ? 2.5 : 1) * [0.92, 1, 1.25][i] - v * 0.3));      // needles stay dark under the snow
    }
    return [kind, s, t.map((v) => v * l)];
  }
  build(cx, cz) {
    const c = this.cat, ox = cx * CELL, oz = cz * CELL, oy = c.height(ox + CELL / 2, oz + CELL / 2), P = [], T = [], H = [], col = [0, 0, 0], step = 16 / Math.sqrt(this.density), n = Math.floor(CELL / step), R = this.habitat(ox + CELL / 2, oz + CELL / 2), alps = R?.habitat !== 'andes', walls = WALLS[R?.habitat] ?? WALLS.alpes, tiles = alps && walls !== WALLS.alpes, flora = R?.flora ?? 'andes', med = flora === 'provence' || flora === 'corse';
    const share = flora === 'alpes' ? [0, 0.97, 0.35, 0.035, 0.012, 0.14, 0.02] : flora !== 'andes' ? [0, 0.95, flora === 'corse' ? 0.75 : 0.55, 0.05, 0.03, 0.15, 0.06] : [0, 0.92, 0.45, 0.05, 0.006, 0.16, 0.14];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = cx * 64 + i, gz = cz * 64 + j, r = hash(gx, gz, 1), x = ox + (i + hash(gx, gz, 2)) * step, z = oz + (j + hash(gx, gz, 3)) * step;
      const k = c.coverAt(x, z); if (!k || k >= 7 || r > share[k] || !this.clear(x, z, med && k !== 1 ? 190 : 70)) continue;
      const y = c.height(x, z); if (flora !== 'andes' && y > 2250) continue; c.colorAt(x, z, col); const dry = smooth(0.55, 0.95, col[0] / (col[1] + 0.01)), [kind, s, t] = this.plant(k, y, gx, gz, flora, dry, col);
      P.push(x - ox, y - oy - 0.15, z - oz, s); T.push(...t, kind + 0.5);
    }
    // houses: lots on a street grid, or scattered along the slope
    const { a, lot, block: B } = GRID, ca = Math.cos(a), sa = Math.sin(a), m = Math.floor(CELL / lot); let core = null;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const px = ox + (i + 0.5) * lot, pz = oz + (j + 0.5) * lot, u = Math.round((px * ca + pz * sa) / lot), v = Math.round((-px * sa + pz * ca) / lot), U0 = u * lot, V0 = v * lot, q = hash(u, v, 12), tile = hash(u, v, 14);
      const fu = ((U0 % B) + B) % B, fv = ((V0 % B) + B) % B; if (alps ? hash(u, v, 21) > 0.42 : fu < 15 || fv < 15) continue;
      const x = U0 * ca - V0 * sa + (hash(u, v, 17) - 0.5) * (alps ? 7 : 1.6), z = U0 * sa + V0 * ca + (hash(u, v, 18) - 0.5) * (alps ? 7 : 1.6); if (c.coverAt(x, z) !== 5 || hash(u, v, 11) > 0.86 || !this.clear(x, z, 260) || med && c.surveyed(x, z)) continue;
      core ??= this.core(ox + CELL / 2, oz + CELL / 2); c.colorAt(x, z, col); const e = (col[0] + col[1] + col[2]) / 3, f = 0.55 + 0.9 * e, pick = (l) => l[hash(u, v, 16) * l.length | 0];
      if (alps) {
        if (tiles) {      // low ochre houses under curved tiles ; blocks of flats in the heart of the cities
          const flat = core > 0.35 && q > 0.72, d = flat ? 12 : 8 + 3 * tile, w = flat ? 13 + 9 * tile : 9 + 5 * q, old = core > 0.3 && !flat; H.push({ x, z, y: c.height(x, z), rot: hash(u >> 2, v >> 2, 19) * 3.14 + (hash(u, v, 20) - 0.5) * 0.3, w, d, h: flat ? 12 + 16 * tile * core : old ? 7 + 6 * tile : 3.2 + (q > 0.5 ? 2.8 : 0), ridge: flat ? 0 : d * 0.5 * (0.30 + 0.08 * q), wall: pick(walls), roof: flat ? [0.42, 0.40, 0.36] : tile > 0.5 ? [0.36, 0.17, 0.095] : [0.33, 0.20, 0.125] }); continue;
        }
        const d = 8 + 4 * tile, w = 9 + 6 * q, tall = core > 0.3 && q > 0.5, rf = tile > 0.55 ? [0.17, 0.10, 0.075] : tile > 0.25 ? [0.12, 0.115, 0.11] : [0.25, 0.12, 0.08];
        H.push({ x, z, y: c.height(x, z), rot: hash(u >> 2, v >> 2, 19) * 3.14 + (hash(u, v, 20) - 0.5) * 0.5, w, d, h: tall ? 8 + 6 * tile : 4.6 + 2.2 * q, ridge: d * 0.5 * (0.52 + 0.35 * q), wall: pick(WALLS.alpes), roof: rf });
      } else {
        const local = core * (0.4 + 0.6 * hash(u >> 3, v >> 3, 15)), high = local > 0.3 && q > 0.91, h = high ? 8 + 34 * local * hash(u, v, 13) ** 2 : 2.9 + (q > 0.72 ? 2.9 : 0) + q * 0.9, pitched = !high && tile > 0.58, d = lot * (0.72 + 0.26 * tile);
        const rf = tile > 0.58 ? [0.30, 0.13, 0.075] : tile > 0.28 ? [0.33, 0.32, 0.3] : [0.19, 0.18, 0.17];
        H.push({ x, z, y: c.height(x, z), rot: a + (pitched && q > 0.45 ? Math.PI / 2 : 0), w: lot * (0.78 + 0.2 * q), d: pitched ? Math.min(d, 10.5) : d, h, ridge: pitched ? 1.3 + 1.1 * q : 0, wall: pick(WALLS.andes), roof: rf.map((r) => r * f) });
      }
    }
    const g = new THREE.Group(), N = P.length / 4;
    if (N) { const geo = this.instanced(this.quad, { aPos: [P, 4], aTint: [T, 4] }, N); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(CELL / 2, 0, CELL / 2), CELL * 0.9); const t = this.both(geo, this.treeMat, this.treeCast, ox, oy, oz); t.renderOrder = 5; g.add(t); }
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
  dispose() { this.reset(); this.group.traverse((m) => m.geometry?.dispose()); this.treeMat.uniforms.uAtlas.value.dispose(); for (const m of [this.treeMat, this.houseMat, this.treeCast, this.houseCast, this.blockMat, this.blockCast]) m?.dispose(); }
  /** Snow line and winter change the trees: start again once they have moved enough */
  season(line, winter) { if (Math.abs(line - this.snow) < 120 && Math.abs(winter - (this.winter ?? 0)) < 0.2) return; this.snow = line; this.winter = winter; this.bare = this.cat.region?.climate.winter == null ? winter : smooth(2300, 1300, line); if (this.alps) this.reset(); }
  reset() { for (const e of this.cells.values()) { this.group.remove(e.g); e.g.children.forEach((m) => m.geometry.dispose()); } this.cells.clear(); }
}
