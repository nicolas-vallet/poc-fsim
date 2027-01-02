// One atmosphere for everything: the sky, the haze between the eye and the mountains, the colour of
// sunlight on the ground and on clouds all come from the same Rayleigh, Mie and ozone coefficients.
import * as THREE from 'three';
import { EARTH_R, clamp, smooth } from '../geo.js';

const BR = [5.802e-6, 13.558e-6, 33.1e-6], BO = [0.650e-6, 1.881e-6, 0.085e-6];
const HR = 8000, HM = 1300;
export const E0 = [10.0, 9.75, 9.3];              // sunlight above the atmosphere, in the scene's own unit

// Shared by every material of the world
export const U = {
  uSky: { value: null }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
  uTrueSun: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uMoonLit: { value: 0 },
  uAmb: { value: new THREE.Color() }, uAmbG: { value: new THREE.Color() }, uCamAlt: { value: 1300 }, uBM: { value: 5e-5 },
  uRun: { value: [new THREE.Vector4(1e7, 0, 1, 0), new THREE.Vector4(1e7, 0, 1, 0)] }, uRunSize: { value: [new THREE.Vector2(), new THREE.Vector2()] }, uNight: { value: 0 }, uTime: { value: 0 }, uCamXZ: { value: new THREE.Vector2() },
  uCloudMap: { value: null }, uCloud: { value: new THREE.Vector4(0, 2600, 4200, 0) }, uCloudOff: { value: new THREE.Vector2() }, uCirrus: { value: 0 },
  uPlane: { value: new THREE.Vector4(0, 0, 0, 0) }, uPlaneDir: { value: new THREE.Vector2(0, -1) }, uWet: { value: 0 }, uOver: { value: 0 },
  uSh0: { value: null }, uSh1: { value: null }, uSh2: { value: null }, uShM: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uShTexel: { value: new THREE.Vector3(1, 1, 1) }, uShOn: { value: 0 },
  uZB: { value: 1150 },                 // the haze is thickest on the floor of the valleys, at this height
  uSnow: { value: new THREE.Vector2(1e5, 0) },       // height of the snow line, how far into winter (0..1)
};
export const CLOUD_TILE = 30000;

export const ATMO = /* glsl */`
#define PI 3.14159265
const vec3 BR=vec3(${BR.join(',')}),BO=vec3(${BO.join(',')});
const float HR=${HR}.,HM=${HM}.,RE=${EARTH_R}.;
uniform float uBM,uZB; uniform float uCamAlt;
float chap(float X,float mu){
  float c=sqrt(1.5708*X);
  if(mu>=0.)return c/((c-1.)*mu+1.);
  float s=sqrt(max(1.-mu*mu,1e-6)),x0=X*s;
  return 2.*exp(min(X-x0,60.))*sqrt(1.5708*x0)-c/((1.-c)*mu+1.);
}
vec3 sunT(float h,float mu){
  float r=RE+h,s=sqrt(max(1.-mu*mu,0.));
  float lit=mu>0.?1.:smoothstep(RE-6000.,RE+4000.,r*s);
  float tr=HR*exp(-h/HR)*chap(r/HR,mu),tm=uBM*HM*exp(-(h-uZB)/HM)*chap(r/HM,mu),to=15000.*chap(r/20000.,max(mu,-.05))*.9*smoothstep(45000.,10000.,h);
  return lit*exp(-(BR*tr+vec3(tm)+BO*to));
}
float phR(float c){return .0596831*(1.+c*c);}
float phM(float c,float g){float k=1.+g*g-2.*g*c;return .0795775*(1.-g*g)/(k*sqrt(k));}
`;

/** Lighting, haze, cloud shadow: what every fragment of the world goes through */
export const WORLD = /* glsl */`
${ATMO}
uniform sampler2D uSky,uCloudMap; uniform vec3 uSunDir,uSunCol,uAmb,uAmbG; uniform float uNight,uTime,uWet; uniform vec2 uCamXZ,uCloudOff; uniform vec4 uCloud;
uniform vec4 uPlane; uniform vec2 uPlaneDir; uniform float uOver;
uniform highp sampler2DShadow uSh0,uSh1,uSh2; uniform mat4 uShM[3]; uniform vec3 uShTexel; uniform float uShOn;
vec3 skyAt(vec3 d){
  float e=asin(clamp(d.y,-1.,1.))/1.5707963;
  return texture(uSky,vec2(atan(d.x,-d.z)/6.2831853+.5,.5+.5*sign(e)*sqrt(abs(e)))).rgb;
}
vec3 hazeAt(vec3 d){                     // light scattered into the line of sight; grey under a closed sky
  vec3 s=skyAt(d); if(uOver<.01)return s;
  return mix(s,(uAmb*.3183+uSunCol*.008)*vec3(1.02,1.,.98)*(.9+.25*d.y),uOver);
}
vec3 extinction(float h0,float dy,float D){
  float a=dy*D/HR,b=dy*D/HM;
  float tr=exp(-h0/HR)*D*(abs(a)<1e-3?1.-.5*a:(1.-exp(-a))/a);
  float tm=uBM*exp(-(h0-uZB)/HM)*D*(abs(b)<1e-3?1.-.5*b:(1.-exp(-b))/b);
  return exp(-(BR*tr+vec3(tm)));
}
vec3 aerial(vec3 col,vec3 rel){
  float D=length(rel); vec3 d=rel/max(D,1e-3);
  vec3 T=extinction(uCamAlt,d.y,D);
  vec3 h=normalize(vec3(d.x,max(d.y,.012),d.z));
  return col*T+hazeAt(h)*(1.-T);
}
float cloudCover(vec2 uv){float n=texture(uCloudMap,uv).r;return smoothstep(1.-uCloud.x,1.-uCloud.x+.28,n);}
float cloudShadow(vec3 rel){
  if(uCloud.x<.01)return 1.;
  float up=uCloud.y+.25*(uCloud.z-uCloud.y)-uCamAlt-rel.y; if(up<0.)return 1.;
  vec2 p=uCamXZ+(rel.xz+uSunDir.xz/max(uSunDir.y,.12)*up)/${CLOUD_TILE}.+uCloudOff;
  return mix(1.,.16,cloudCover(p)*smoothstep(.02,.15,uSunDir.y));
}
float planeShadow(vec3 rel){            // the aeroplane's own shadow, seen on the ground
  vec2 p=rel.xz-uPlane.xy; if(uPlane.w<=0.||dot(p,p)>400.)return 1.;
  p=vec2(dot(p,vec2(-uPlaneDir.y,uPlaneDir.x)),dot(p,uPlaneDir)); float s=uPlane.z;
  float f=max(abs(p.x)-mix(.55,.12,smoothstep(0.,-5.5,p.y)),max(p.y-2.1,-p.y-5.8));
  float w=max(abs(p.x)-5.5,abs(p.y+.1)-.78),t=max(abs(p.x)-1.7,abs(p.y+5.2)-.45);
  return 1.-uPlane.w*(1.-smoothstep(-s,s,min(f,min(w,t))));
}
float shTap(highp sampler2DShadow m,vec3 p){
  float t=1./float(textureSize(m,0).x),a=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec2 k=vec2(cos(a),sin(a))*t,j=vec2(-k.y,k.x);
  return .25*(texture(m,vec3(p.xy+k*.5,p.z))+texture(m,vec3(p.xy-k*.9,p.z))+texture(m,vec3(p.xy+j*1.3,p.z))+texture(m,vec3(p.xy-j*1.6,p.z)));
}
float castShadow(vec3 rel,vec3 n){       // trees, houses and the aeroplane between this point and the sun
  if(uShOn<.5)return 1.;
  vec3 r=rel; r.y+=dot(r.xz,r.xz)*${(1 / (2 * EARTH_R)).toExponential(6)}; float sl=1.2+2.5*(1.-max(dot(n,uSunDir),0.)); vec3 p,e;
  p=(uShM[0]*vec4(r+n*uShTexel.x*sl,1.)).xyz; e=abs(p-.5); if(max(e.x,e.y)<.49&&e.z<.5)return shTap(uSh0,p);
  p=(uShM[1]*vec4(r+n*uShTexel.y*sl,1.)).xyz; e=abs(p-.5); if(max(e.x,e.y)<.49&&e.z<.5)return shTap(uSh1,p);
  p=(uShM[2]*vec4(r+n*uShTexel.z*sl,1.)).xyz; e=abs(p-.5); float m=max(e.x,e.y); if(m<.5&&e.z<.5)return mix(shTap(uSh2,p),1.,smoothstep(.4,.49,m));
  return 1.;
}
vec3 shade(vec3 alb,vec3 n,float ao,float sun,vec3 rel){
  float ndl=max(dot(n,uSunDir),0.);
  return alb*.3183*(uSunCol*ndl*sun+mix(uAmbG,uAmb,.5+.5*n.y)*ao);
}
`;
export const VERT_HEAD = /* glsl */`
varying vec3 vRel;
vec4 place(vec4 mv,float pull){        // camera-relative position, with the curvature of the Earth
  vec3 rel=mv.xyz*mat3(viewMatrix); rel.y-=dot(rel.xz,rel.xz)*${(1 / (2 * EARTH_R)).toExponential(6)}; vRel=rel;
  return projectionMatrix*vec4(mat3(viewMatrix)*(rel*(1.-pull)),1.);
}`;

/** Same transmittance as the shader, for the processor */
function chap(X, mu) {
  const c = Math.sqrt(1.5708 * X);
  if (mu >= 0) return c / ((c - 1) * mu + 1);
  const s = Math.sqrt(Math.max(1 - mu * mu, 1e-6)), x0 = X * s;
  return 2 * Math.exp(Math.min(X - x0, 60)) * Math.sqrt(1.5708 * x0) - c / ((1 - c) * mu + 1);
}
export function sunTransmittance(h, mu, bm) {
  const r = EARTH_R + h, s = Math.sqrt(Math.max(1 - mu * mu, 0));
  const lit = mu > 0 ? 1 : smooth(EARTH_R - 6000, EARTH_R + 4000, r * s);
  const tr = HR * Math.exp(-h / HR) * chap(r / HR, mu), tm = bm * HM * Math.exp(-(h - U.uZB.value) / HM) * chap(r / HM, mu), to = 15000 * chap(r / 20000, Math.max(mu, -0.05)) * 0.9 * (1 - smooth(10000, 45000, h));
  return BR.map((b, i) => lit * Math.exp(-(b * tr + tm + BO[i] * to)));
}

const SKY_FRAG = /* glsl */`
${ATMO}
varying vec2 vUv; uniform vec3 uTrueSun,uMoonDir; uniform float uMoonLit;
const vec3 E0=vec3(${E0.join(',')});
vec3 march(vec3 d,vec3 s,out vec3 T){
  float r0=RE+uCamAlt,b=r0*d.y,top=RE+80000.,disc=b*b-r0*r0+top*top,t1=-b+sqrt(disc);
  float gd=b*b-r0*r0+(RE+uZB-550.)*(RE+uZB-550.); if(d.y<0.&&gd>0.)t1=min(t1,max(-b-sqrt(gd),10.));
  float c=dot(d,s),pr=phR(c),pm=mix(phM(c,.76),phM(c,.3),.25); vec3 L=vec3(0.); T=vec3(1.); float prev=0.;
  for(int i=0;i<28;i++){
    float u=(float(i)+1.)/28.,t=t1*u*u,dt=t-prev,tm=prev+dt*.5; prev=t;
    vec3 p=vec3(0.,r0,0.)+d*tm; float r=length(p),h=r-RE,mu=dot(p,s)/r;
    float rr=exp(-h/HR),rm=uBM*exp(-(h-uZB)/HM),oz=max(0.,1.-abs(h-25000.)/15000.);
    vec3 sr=BR*rr; vec3 ext=sr+vec3(rm)+BO*oz; vec3 st=sunT(h,mu);
    vec3 S=st*(sr*pr+rm*.92*pm)+sunT(h,mu*.9+.06)*(sr+rm*.92)*.062;
    vec3 a=exp(-ext*dt); L+=T*S*(1.-a)/max(ext,vec3(1e-9)); T*=a;
  }
  return L;
}
void main(){
  float e=(vUv.y-.5)*2.; e=sign(e)*e*e*1.5707963; float az=(vUv.x-.5)*6.2831853;
  vec3 d=vec3(sin(az)*cos(e),sin(e),-cos(az)*cos(e)),T;
  vec3 L=march(d,uTrueSun,T)*E0;
  L+=march(d,uMoonDir,T)*uMoonLit*vec3(.75,.9,1.15);
  L+=vec3(.5,.72,1.1)*2.6e-4*(.6+.4*(1.-abs(d.y)));
  gl_FragColor=vec4(L,1.);
}`;

const DOME_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; uniform vec3 uTrueSun,uMoonDir; uniform float uMoonLit,uCirrus; uniform mat3 uStars;
void main(){
  vec3 d=normalize(vRel),L=skyAt(d);
  float c=dot(d,uTrueSun); vec3 T=sunT(uCamAlt,d.y);
  float disc=smoothstep(.9999895,.9999915,c); L+=T*disc*vec3(10.,9.8,9.3)*1800.*step(-.02,d.y);
  L+=T*(pow(max(c,0.),6000.)*6.);
  float m=dot(d,uMoonDir);
  if(m>.99998){ vec3 q=(d-uMoonDir*m)*240.; vec3 nn=normalize(q-uMoonDir*sqrt(max(0.,1.-dot(q,q)))); L+=T*max(0.,dot(nn,uTrueSun))*(.7+.3*texture(uCloudMap,q.xy*.3+.2).r)*.45; }
  if(uNight>.01&&d.y>-.05){                                          // the Milky Way, behind the stars of stars.js
    vec3 q=uStars*d; float b=dot(q,vec3(-.8677,-.1979,.4560)),c1=dot(q,vec3(-.0549,-.8734,-.4838)); vec2 g=vec2(atan(dot(q,vec3(.4941,-.4448,.7470)),c1)*.159155*3.,b*.5); float n=textureLod(uCloudMap,g,0.).r,n2=textureLod(uCloudMap,g*2.+.3,0.).r;      // height above the plane of the Galaxy
    float c0=max(c1,0.),core=.55+1.6*pow(c0,3.),w=b+(n-.5)*.10,band=exp(-w*w*mix(60.,26.,c0)),rift=exp(-pow((b+(n2-.5)*.09)*24.,2.))*smoothstep(.25,.7,c0+.25*n2);
    L+=T*uNight*vec3(.95,.96,1.05)*band*core*6e-4*(.35+n)*(1.-.75*rift);
  }
  if(uCirrus>.01&&d.y>.02){
    float t=(9500.-uCamAlt)/(d.y+.04); vec2 p=uCamXZ+d.xz*t/${CLOUD_TILE}.+uCloudOff*1.7;
    float n=texture(uCloudMap,p*vec2(.35,1.1)).r*.6+texture(uCloudMap,p*vec2(1.3,3.9)+.3).r*.4;
    float a=smoothstep(1.-uCirrus*.75,1.25,n+.18)*smoothstep(.02,.2,d.y)*.75;
    L=mix(L,uSunCol*(.10+.5*phM(c,.6))+uAmb*.25,a*.8);
  }
  gl_FragColor=vec4(L,1e4);
}`;

export class Atmosphere {
  constructor(renderer) {
    this.r = renderer;
    this.rt = new THREE.WebGLRenderTarget(256, 160, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
    U.uSky.value = this.rt.texture;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: U, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: SKY_FRAG }));
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.stars = { value: new THREE.Matrix3() };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms: { ...U, uStars: this.stars }, side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false,
      vertexShader: 'varying vec3 vRel;void main(){vRel=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*1000.,1.);}', fragmentShader: DOME_FRAG }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    this.key = '';
  }
  /** sun, moon: unit vectors; alt: camera metres; visibility in metres at the valley floor */
  update({ sun, moon, moonPhase, alt, visibility, lst, lat, cover }) {
    U.uTrueSun.value.copy(sun); U.uMoonDir.value.copy(moon); U.uCamAlt.value = Math.max(alt, U.uZB.value - 850, 20);
    const bm = U.uBM.value = Math.max(3.912 / visibility - 1.2e-5, 2e-6);
    const day = smooth(-0.10, 0.02, sun.y);
    U.uNight.value = 1 - smooth(-0.16, -0.06, sun.y);
    U.uMoonLit.value = 0.011 * moonPhase * smooth(-0.05, 0.1, moon.y);
    const key = [sun.x, sun.y, sun.z, moon.y].map((v) => v.toFixed(3)).join() + Math.round(alt / 40) + bm.toFixed(6) + U.uMoonLit.value.toFixed(5);
    if (key !== this.key) {
      this.key = key;
      const t = this.r.getRenderTarget(); this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(t);
    }
    // direct light: the sun, or the moon once it is brighter
    const S = sunTransmittance(alt, sun.y, bm).map((v, i) => v * E0[i] * smooth(-0.012, 0.012, sun.y));
    const M = sunTransmittance(alt, moon.y, bm).map((v, i) => v * U.uMoonLit.value * [0.75, 0.9, 1.15][i]);
    const moonRules = sun.y < -0.02 && M[1] > S[1];
    U.uSunDir.value.copy(moonRules ? moon : sun); U.uSunCol.value.setRGB(...(moonRules ? M : S));
    // sky light on a flat surface, fitted to the integral of the sky above
    const mu = Math.max(sun.y, 0), warm = smooth(0.35, 0, sun.y);
    const k = day * (0.25 + 2.3 * Math.pow(mu, 0.55)) * (1 + 2200 * bm) * (1 - 0.35 * cover * 0.6);
    const twi = Math.exp(-Math.max(0, -sun.y) * 42);
    const g = 1.7e-3 + U.uMoonLit.value * 0.25;
    U.uAmb.value.setRGB(k * twi * (0.50 + 0.16 * warm) + g * 0.6, k * twi * (0.72 + 0.02 * warm) + g * 0.8, k * twi * (1.14 - 0.1 * warm) + g * 1.25);
    { const a = U.uAmb.value, l = a.r * 0.25 + a.g * 0.65 + a.b * 0.1, w = 0.22 + 0.6 * smooth(0.6, 1, cover); a.r = l + (a.r - l) * (1 - w); a.g = l + (a.g - l) * (1 - w); a.b = l + (a.b - l) * (1 - w); }
    const e = [0, 1, 2].map((i) => [S[i], M[i]][moonRules ? 1 : 0] * Math.max(U.uSunDir.value.y, 0) + U.uAmb.value.toArray()[i]);
    U.uAmbG.value.setRGB(e[0] * 0.13, e[1] * 0.115, e[2] * 0.085);
    this.illuminance = e[1];
    // stars follow sidereal time
    const a = lst * Math.PI / 12, c = Math.cos(a), s = Math.sin(a), cl = Math.cos(lat), sl = Math.sin(lat);
    // columns: east, up, south expressed in equatorial axes
    this.stars.value.set(-s, c * cl, c * sl, c, s * cl, s * sl, 0, sl, -cl);
  }
  exposure() { return clamp(3.0 * Math.pow(this.illuminance, -0.85), 0.05, 70); }
}

/** Sun and moon from the date: good to a few hundredths of a degree, plenty for light and shadow */
export function celestial(date, lat, lon) {
  const r = Math.PI / 180, d = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const eps = (23.439 - 4e-7 * d) * r, gmst = (18.697374558 + 24.06570982441908 * d) % 24, lst = ((gmst + lon / 15) % 24 + 24) % 24;
  const place = (ra, dec) => {
    const H = lst * 15 * r - ra, f = lat * r;
    const up = Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H);
    const east = -Math.cos(dec) * Math.sin(H), north = Math.sin(dec) * Math.cos(f) - Math.cos(dec) * Math.sin(f) * Math.cos(H);
    return new THREE.Vector3(east, up, -north).normalize();
  };
  const ecl = (l, b) => [Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l)), Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l))];
  const g = (357.529 + 0.98560028 * d) * r, L = (280.459 + 0.98564736 * d) * r + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const Lm = (218.316 + 13.176396 * d) * r, M = (134.963 + 13.064993 * d) * r, F = (93.272 + 13.22935 * d) * r, D = (297.85 + 12.190749 * d) * r;
  const lm = Lm + (6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D)) * r, bm = 5.128 * Math.sin(F) * r;
  const sun = place(...ecl(L, 0)), moon = place(...ecl(lm, bm));
  return { sun, moon, phase: (1 - Math.cos(lm - L) * Math.cos(bm)) / 2, lst };
}
