// Terrain: a quadtree of tiles whose depth follows the data. Where only a 138 m relief is known the
// tree stops early; around Salta, or next to a runway, it goes down to 16 m cells.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { clamp } from '../geo.js';
import { GRID } from './scenery.js';

const N = 64, ROOT = 65536;

const VERT = /* glsl */`
${VERT_HEAD}
uniform vec4 uRectA,uRectB,uRectN,uRectC,uRectD,uOpen; varying vec2 vA,vB,vN,vC,vD,vLoc;
void main(){
  vec4 w=modelMatrix*vec4(position,1.); vec2 p=position.xz; vLoc=p;
  vA=clamp((p-uRectA.xy)*uRectA.zw,uOpen.xy,uOpen.zw); vB=(p-uRectB.xy)*uRectB.zw; vN=(p-uRectN.xy)*uRectN.zw; vC=clamp((p-uRectC.xy)*uRectC.zw,uOpen.xy,uOpen.zw); vD=(p-uRectD.xy)*uRectD.zw;
  gl_Position=place(modelViewMatrix*vec4(position,1.),0.);
}`;

const FRAG = /* glsl */`
${WORLD}
uniform vec4 uRun[2]; uniform vec2 uRunSize[2];
varying vec3 vRel; varying vec2 vA,vB,vN,vC,vD,vLoc;
uniform sampler2D uImgA,uImgB,uNrmA,uNrmB,uCovA,uCovB,uNoise,uRock,uShade; uniform vec3 uTown; uniform vec3 uHas; uniform vec4 uBand; uniform vec2 uSnow;
float border(vec2 u,float b){vec2 m=min(u,1.-u);return smoothstep(0.,b,min(m.x,m.y));}
// enlarged pictures: smooth curve through the pixels, plus the contrast that enlarging loses
vec3 cubic(sampler2D t,vec2 uv){
  vec2 sz=vec2(textureSize(t,0)),d=max(abs(dFdx(uv)),abs(dFdy(uv)))*sz; float lod=log2(max(max(d.x,d.y),1e-6));
  vec3 c; if(lod<0.){
    vec2 q=uv*sz-.5,i=floor(q),f=q-i,f2=f*f,w0=f2*(f*-.5+1.)-.5*f,w1=f2*(1.5*f-2.5)+1.,w3=f2*(.5*f-.5),w2=1.-w0-w1-w3,w12=w1+w2;     // Catmull-Rom
    vec2 a=(i-.5)/sz,b=(i+.5+w2/w12)/sz,e=(i+2.5)/sz;
    c=textureLod(t,vec2(b.x,a.y),0.).rgb*w12.x*w0.y+textureLod(t,vec2(a.x,b.y),0.).rgb*w0.x*w12.y+textureLod(t,b,0.).rgb*w12.x*w12.y+textureLod(t,vec2(e.x,b.y),0.).rgb*w3.x*w12.y+textureLod(t,vec2(b.x,e.y),0.).rgb*w12.x*w3.y;
    c/=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y;
  } else c=texture(t,uv).rgb;
  vec3 s=textureLod(t,uv,max(lod,0.)+2.).rgb; const vec3 Y=vec3(.3,.6,.1); float a=dot(c,Y),b=dot(s,Y); return c*clamp(1.+(a-b)/max(a,.02)*.6,.5,1.6);
}
vec3 smoothN(sampler2D t,vec2 uv){ vec2 z=vec2(textureSize(t,0)),q=uv*z-.5,f=fract(q); f=f*f*(3.-2.*f); return texture(t,(floor(q)+f+.5)/z).rgb; }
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
  vec3 alb=wb<1.?cubic(uImgA,vA):vec3(0.); if(wb>0.)alb=mix(alb,cubic(uImgB,vB),wb);
  vec3 nA=wn<1.?(D<9000.?smoothN(uNrmA,vA):texture(uNrmA,vA).rgb):vec3(0.); if(wn>0.)nA=mix(nA,D<9000.?smoothN(uNrmB,vN):texture(uNrmB,vN).rgb,wn);
  vec4 cov=texture(uCovA,vC); if(wc>0.)cov=mix(cov,texture(uCovB,vD),wc);
  alb*=.3558; alb=max(alb,vec3(.004));
  vec3 n=normalize(vec3(nA.x,sqrt(max(0.,1.-dot(nA.xy,nA.xy))),nA.y));

  float alt=uCamAlt+vRel.y+dot(vRel.xz,vRel.xz)/1.2742e7,snow=smoothstep(.20,.34,min(alb.r,alb.b))*smoothstep(1.35,1.1,alb.r/max(alb.b,.01));
  cov.a*=smoothstep(.985,.9975,n.y);                       // water lies flat: on a slope it was a shadow
  cov.g*=1.-snow; cov.r*=1.-snow*.8;

  // detail the satellite cannot see, chosen by what grows there
  vec2 p=vLoc; float open=1.-max(cov.r,cov.b),soft=max(cov.r,max(cov.g,cov.b));
  vec4 t1=texture(uNoise,p/8.),t2=texture(uNoise,p/64.)*.5+texture(uNoise,mat2(.5,-1.,1.,.5)*p/256.)*.5,t3=texture(uNoise,p/1024.),t4=texture(uNoise,p/16.+.3)*.55+texture(uNoise,mat2(1.,.5,-.5,1.)*p/128.)*.45;
  // the snow of the season, on top of what the picture already shows
  float fall=smoothstep(uSnow.x-200.,uSnow.x+350.,alt+(t3.b-.5)*420.+n.z*220.)*smoothstep(.42,.72,n.y+(t4.g-.5)*.25)*(1.-smoothstep(.3,.6,cov.a)); snow=max(snow,fall); cov.g*=1.-fall;
  float f0=exp(-D/22.),f1=exp(-D/90.),f2=exp(-D/(900.+2600.*(1.-soft))),f3=exp(-D/(wb>.5?6000.:22000.));
  float m=1.+f1*(t1.r-.5)*.5*open+f1*(t1.a-.5)*.4*cov.g+f2*(t4.b-.5)*.5*(1.-.6*snow)+f2*(t2.g-.5)*.35*(1.-.7*snow)+f3*(t3.b-.5)*.35;
  float canopy=cov.r*exp(-D/14000.);
  float bare=(1.-cov.r)*(1.-cov.g)*(1.-cov.b)*(1.-cov.a),steep=smoothstep(.985,.80,n.y);
  m*=mix(1.,.45+1.15*t2.g*t4.g*2.,canopy*.85);
  float arid=smoothstep(1.12,1.45,alb.r/max(alb.g,.01))*(1.-cov.r)*(1.-cov.b)*(1.-cov.a); bare=max(bare,arid*.9); cov.g*=1.-.7*arid;
  // rock and scree: the same broken relief at four sizes, laid on the slope it belongs to
  float rocky=clamp(bare*(.85+.4*steep)+steep*(1.-cov.r)*.5,0.,1.)*(1.-.75*snow);
  if(rocky>.02&&D<16000.){
    vec2 side=abs(n.x)>abs(n.z)?vec2(p.y,-alt):vec2(p.x,-alt); float wall=smoothstep(.80,.60,n.y);
    vec2 q=mix(p,side,step(.5,wall)); vec3 N=vec3(0.); float H=0.,C=0.;
    vec4 a=texture(uRock,q/512.),b=texture(uRock,mat2(0.,-1.,1.,0.)*q/128.+.31),c=texture(uRock,q/32.+.57),e=texture(uRock,mat2(0.,1.,-1.,0.)*q/4.+.13);
    float g0=exp(-D/9000.),g1=exp(-D/5000.),g2=exp(-D/650.),g3=exp(-D/70.);
    N.xz=(a.rg-.5)*2.4*g0+(vec2(b.g,1.-b.r)-.5)*2.1*g1+(c.rg-.5)*1.3*g2+(vec2(1.-e.g,e.r)-.5)*1.1*g3;
    H=(a.b-.5)*1.3*g0+(b.b-.5)*.8*g1+(c.b-.5)*.65*g2+(e.b-.5)*.55*g3; C=(a.a-.58)*.9*g0+(b.a-.58)*.9*g1+(c.a-.58)*.8*g2+(e.a-.58)*.7*g3;
    vec2 st=vec2(alt/46.+t3.b*1.6,(p.x+p.y)/1024.); float strata=texture(uNoise,st).g*.55+texture(uNoise,st*vec2(5.3,2.)).r*.45;     // beds of rock on bare slopes
    m+=rocky*(H*1.35+C*1.5+steep*(strata-.5)*.95*g0);
    n=normalize(n+mix(vec3(N.x,0.,N.z),abs(n.x)>abs(n.z)?vec3(0.,N.z,N.x):vec3(N.x,N.z,0.),step(.5,wall))*rocky*(.85+.6*steep));
    alb=mix(alb,alb*vec3(1.06,1.,.93),rocky*clamp(H*1.5,0.,1.));
  }
  alb*=max(m,.12);
  alb=mix(alb,alb*vec3(1.10,1.03,.76)+vec3(.006,.005,0.),cov.g*f2*(t4.r-.3)*.9);
  if(cov.g>.1&&D<120.){ vec4 b=texture(uNoise,p/2.+.2),c=texture(uNoise,mat2(.5,-1.,1.,.5)*p/1.); float k=cov.g*exp(-D/35.); alb*=1.+k*((b.a-.5)*.7+(c.r-.5)*.6); alb=mix(alb,vec3(.16,.125,.075)*(.7+.6*b.g),k*smoothstep(.62,.8,t4.g)*.55); n=normalize(n+vec3(c.r-c.g,0.,c.b-c.a)*.35*k); }
  float road=0.,walk=0.; if(uTown.z>.5&&cov.b>.25&&D<7000.){          // streets of the grid on which the houses stand
    vec2 g=mat2(.99755,.06994,-.06994,.99755)*p+uTown.xy,q=mod(g,105.6); vec2 e=abs(q-7.5); float l=min(e.x,e.y),w=max(fwidth(g.x),.05);
    float in_=smoothstep(.25,.6,cov.b); road=in_*smoothstep(4.2+w,4.2-w,l)*min(1.,9./w); walk=in_*smoothstep(6.6+w,6.6-w,l)*(1.-road)*min(1.,5./w);
  }
  alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.02,.98,.92)*.62,cov.b*exp(-D/2500.)*.6);
  alb=mix(alb,vec3(.105,.102,.098)*(.8+.4*t1.r),road*.9); alb=mix(alb,vec3(.26,.245,.22)*(.8+.4*t4.b),walk*.8);
  if(uSnow.y>0.){ alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.16,1.0,.74),uSnow.y*(.6*cov.g+.3*cov.r)); }                     // straw and bare woods of winter
  alb=mix(alb,vec3(.74,.78,.84)*(.94+.12*t2.g),fall*(1.-.62*cov.r)*(1.-.45*cov.b)*(1.-.5*road));
  n=normalize(n+(vec3(t1.r-t1.g,0.,t1.b-t1.a)*.14*f1+vec3(t2.r-t2.g,0.,t2.b-t2.a)*(.12+.6*canopy)*f2)*(1.-.6*snow));

  float sun=texture(uShade,vA).r*cloudShadow(vRel)*planeShadow(vRel)*castShadow(vRel,n);
  alb*=1.-.35*uWet*(1.-cov.r);
  vec3 L=shade(alb,n,nA.z*(1.-.25*canopy),sun,vRel);
  L+=alb*.3183*uSunCol*sun*cov.r*.25*max(0.,dot(v,uSunDir))*max(uSunDir.y,0.);            // leaves let the light through
  if(snow>.01){ vec3 h=normalize(uSunDir-v); L+=uSunCol*sun*snow*(pow(max(dot(n,h),0.),24.)*.03+step(.9965,hash2(floor(p*9.)+floor(v.xz*40.)))*.25*exp(-D/40.)); }
  float water=smoothstep(.45,.6,cov.a);
  if(water>0.){
    float w0=exp(-D/500.),w1=exp(-D/1400.),w2=exp(-D/7000.); vec2 f=vec2(uTime*.35,uTime*.22); vec4 a=texture(uNoise,p/16.+f/16.),b=texture(uNoise,mat2(.5,-1.,1.,.5)*p/64.-f.yx/64.),c=texture(uNoise,p/4.-f/4.),d=texture(uNoise,mat2(.8,-.6,.6,.8)*p/610.+f.yx/610.),g=texture(uNoise,mat2(.6,.8,-.8,.6)*p/2900.);
    vec3 wn2=normalize(vec3((a.r-a.g)*.045*w1+(b.r-b.g)*.05*w2+(c.r-c.g)*.05*w0+(d.r-d.g)*.035,1.,(a.b-a.a)*.045*w1+(b.b-b.a)*.05*w2+(c.b-c.a)*.05*w0+(d.b-d.a)*.035)); vec3 r=reflect(v,wn2); r.y=abs(r.y)+.02; r=normalize(r);
    float F=.02+.98*pow(1.-max(dot(-v,wn2),0.),5.)*(1.-.35*smoothstep(1500.,9000.,D)*(.6+.8*g.b)); vec3 deep=mix(alb,vec3(.012,.030,.030),.6);
    vec3 W=deep*.3183*(uSunCol*max(uSunDir.y,0.)*sun+uAmb)*.8+F*hazeAt(r)+uSunCol*sun*F*pow(max(dot(r,uSunDir),0.),350.)*40.;
    L=mix(L,W,water);
  }
  if(uNight>.01){ float px=length(fwidth(vLoc)),town=cov.b*smoothstep(.15,.5,cov.b);
    for(int i=0;i<2;i++){vec2 q=vRel.xz-uRun[i].xy,r=abs(vec2(dot(q,uRun[i].zw),dot(q,vec2(-uRun[i].w,uRun[i].z))))-uRunSize[i]; town*=smoothstep(0.,40.,max(r.x,r.y));}      // no street lamps on the strip of a runway
    L+=uNight*lamps(p,px,town)*.03; }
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
/** Where this tile lies on the street grid of scenery.js; z: 1 if towns here are laid out on a grid */
function streets(x, z, cover) { const c = Math.cos(GRID.a), s = Math.sin(GRID.a), m = (v) => ((v % GRID.block) + GRID.block) % GRID.block; return new THREE.Vector3(m(x * c + z * s), m(-x * s + z * c), cover.habitat === 'andes' ? 1 : 0); }
function coverMap(src) {
  const d = src.data, o = new Uint8Array(d.length * 4);
  for (let i = 0; i < d.length; i++) { const c = d[i], k = i * 4; o[k] = c === 1 ? 255 : c === 2 ? 70 : 0; o[k + 1] = c === 3 || c === 4 || c === 9 ? 255 : c === 2 ? 90 : 0; o[k + 2] = c === 5 ? 255 : 0; o[k + 3] = c === 8 ? 255 : 0; }
  return finish(new THREE.DataTexture(o, src.width, src.height, THREE.RGBAFormat));
}

export class Terrain {
  constructor(catalog, noise, rock) {
    this.cat = catalog; this.group = new THREE.Group(); this.detail = 2; this.tiles = new Map(); this.free = []; this.pending = 0;
    for (const s of catalog.image) s.tex = finish(new THREE.Texture(s.bitmap));
    for (const s of catalog.relief) s.tex = normalMap(s);
    for (const s of catalog.cover) s.tex = coverMap(s);
    this.noise = { value: noise }; this.rock = { value: rock }; this.shadeInit();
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
    const c = this.cat, cell = c.cellIn(x, z, x + size, z + size), least = cell < 10 ? 512 : 1024; if (c.padsIn(x, z, x + size, z + size).length) return least;
    return clamp(2 ** Math.ceil(Math.log2(cell * 0.55 * N)), least, ROOT);
  }
  build(x0, z0, size) {
    const c = this.cat, M = N + 1, step = size / N, pos = new Float32Array(this.verts * 3);
    const src = c.relief.filter((s) => s.touches(x0, z0, x0 + size, z0 + size)), pads = c.padsIn(x0, z0, x0 + size, z0 + size);
    const cy = c.height(x0 + size / 2, z0 + size / 2, src, pads); let lo = 1e9, hi = -1e9;
    for (let j = 0, k = 0; j < M; j++) for (let i = 0; i < M; i++, k += 3) {
      const X = x0 + i * step, Z = z0 + j * step, h = c.height(X, Z, src, pads) - cy - (pads.length && c.paved(X, Z) ? 0.45 : 0);      // the paving is laid above: the ground stays under it
       pos[k] = i * step; pos[k + 1] = h; pos[k + 2] = j * step;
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
      uNoise: this.noise, uRock: this.rock, uTown: { value: streets(x0, z0, cB ?? cA) }, uShade: { value: this.shade }, uHas: { value: new THREE.Vector3(+!!iB, +!!nB, +!!cB) }, uBand: { value: new THREE.Vector4(0.06, 0.06, 0.06, 0) },
      uOpen: { value: new THREE.Vector4(...iA.open.map((o, i) => (o ? [0.0005, 0.0005, 0.9995, 0.9995][i] : i < 2 ? -1e3 : 1e3))) }, uRectA: { value: rect(iA) }, uRectB: { value: rect(iB ?? iA) }, uRectN: { value: rect(nB ?? nA) }, uRectC: { value: rect(cA) }, uRectD: { value: rect(cB ?? cA) } } });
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
