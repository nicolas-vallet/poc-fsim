// Rendering of the outside world: land and sky in HDR, then ray-marched clouds at half size, then
// the cockpit with its own short-range camera, occlusion, glare, and the film curve.
import * as THREE from 'three';
import { U, WORLD, CLOUD_TILE } from './atmosphere.js';
import { cloudVolume } from './noise.js';
import { SunShadows } from './shadows.js';

const FULL = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

const CLOUD_FRAG = /* glsl */`
precision highp sampler3D;
${WORLD}
varying vec2 vUv; uniform sampler2D tWorld,tPrev; uniform sampler3D uVol; uniform mat4 uInvProj,uPrevVP; uniform mat3 uCamRot; uniform vec3 uMove;
uniform vec3 uCloudSun; uniform float uPix,uSteps,uFrame,uHist,uFlat; uniform vec2 uRes;
float uLod=0.;
float coverAt(vec2 uv){float n=textureLod(uCloudMap,uv,uLod).r;return smoothstep(1.-uCloud.x,1.-uCloud.x+.28,n);}   // the level is given: inside a march, neighbours stand at different depths
float density(vec3 q,float h,float c,float px){       // q: metres around the camera, h: 0 base, 1 top, c: cover here, px: width of a pixel there, in metres
  float top=mix(.30+.70*c*c,1.,uFlat),prof=smoothstep(0.,.05,h)*(1.-smoothstep(top*.45,top,h));
  float d=mix(min(c*1.25,1.1),c*.55+.45,uFlat)*prof; if(d<.03)return 0.;
  vec3 p=(vec3(uCamXZ.x+uCloudOff.x,0.,uCamXZ.y+uCloudOff.y)*${CLOUD_TILE}.+q)/3000.; p.y=(q.y+uCamAlt)/3000.-uTime*.0010;
  d-=(1.-textureLod(uVol,p,log2(max(px,1.)/47.)).r)*mix(1.25,.6,uFlat); if(d<=0.)return 0.;
  if(px<150.){float b=textureLod(uVol,p*5.,log2(max(px,1.)/9.4)).g,e=textureLod(uVol,p*17.,log2(max(px,1.)/2.8)).g; d-=mix(b*.7+e*.3,1.-b*.65-e*.35,smoothstep(0.,.35,h))*.50*(1.-smoothstep(.15,.7,d));}
  return smoothstep(0.,.20,d)*uCloud.w;
}
float hit(float dy,float dh){                 // distance at which a ray reaches a height above the eye, on a round Earth
  float c=(1.-dy*dy)/(2.*RE); float k=dy*dy+4.*c*dh; if(k<0.)return -1.;
  float s=sqrt(k); if(c<1e-10)return dh/dy;
  float a=(-dy+s)/(2.*c),b=(-dy-s)/(2.*c); return dh>=0.?(dy>0.?2.*dh/(dy+s):a):(dy<0.?( -2.*dh/(-dy+s)):-1.);
}
void main(){
  vec4 pv=uInvProj*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(uCamRot*(pv.xyz/pv.w));
  float scene=texture(tWorld,vUv).a*1000.; if(scene<=0.)scene=1e7;
  float lo=uCloud.y-uCamAlt,hi=uCloud.z-uCamAlt,t0,t1;
  if(lo>0.){t0=hit(d.y,lo);t1=hit(d.y,hi);}
  else if(hi<0.){t0=hit(d.y,hi);t1=hit(d.y,lo);if(t1<0.)t1=6e4;}
  else{t0=0.;float a=hit(d.y,hi),b=hit(d.y,lo);t1=d.y<0.&&b>0.?b:a;if(t1<0.)t1=6e4;}
  vec4 o=vec4(0.,0.,0.,1.); float mid=t0<0.?2e4:t0+1500.;
  if(t0>=0.&&t0<7e4&&uCloud.x>.01){
    t1=min(min(t1,scene),t0+mix(12000.,38000.,smoothstep(.3,.02,abs(d.y))));
    if(t1>t0){
      float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588,vec2(.06711056,.00583715)))),q0=40./uSteps;
      float t=t0,c=dot(d,uSunDir),sum=0.,wsum=0.,dt,in_=0.,tp=t0; bool first=true; vec2 o2=uCamXZ+uCloudOff;
      float ph[3]; ph[0]=mix(phM(c,.8),phM(c,-.2),.35);ph[1]=mix(phM(c,.45),phM(c,-.1),.4);ph[2]=.0796;
      vec3 amb=uAmb*.3183; t+=ign*max(90.,t*.02)*q0;
      for(int i=0;i<200;i++){
        if(t>t1||o.a<.015||float(i)>uSteps*3.2)break;
        vec3 q=d*t; q.y+=t*t*(1.-d.y*d.y)/(2.*RE); float h=(q.y-lo)/(hi-lo);
        uLod=max(0.,log2(t*uPix/58.)); float cv=coverAt(o2+q.xz/${CLOUD_TILE}.);                // the map alone says where the sky is empty: long strides there
        if(cv<.04){dt=max(160.,t*.03)*q0;tp=t;t+=dt;first=true;in_=0.;continue;}
        dt=max(45.,t*.0085)*q0; first=false;
        float de=density(q,h,cv,t*uPix);
        if(de>0.&&in_<=0.){                        // entering: close in on the surface, then look at it in short steps
          float a=tp,b=t; for(int k=0;k<5;k++){float m=.5*(a+b);vec3 g=d*m;g.y+=m*m*(1.-d.y*d.y)/(2.*RE);if(density(g,(g.y-lo)/(hi-lo),coverAt(o2+g.xz/${CLOUD_TILE}.),m*uPix)>0.)b=m;else a=m;}
          in_=max(14.,t*.0016)*q0; t=b+in_*ign; q=d*t; q.y+=t*t*(1.-d.y*d.y)/(2.*RE); h=(q.y-lo)/(hi-lo); de=max(density(q,h,coverAt(o2+q.xz/${CLOUD_TILE}.),t*uPix),.02);
        }
        if(in_>0.){if(de>0.){dt=min(in_,dt);in_*=1.5;}else in_=0.;}
        if(de>0.){
          float od=0.,s=45.; vec3 l=q;
          for(int j=0;j<5;j++){l+=uSunDir*s;float hh=(l.y-lo)/(hi-lo);if(hh>1.||hh<0.)break;od+=density(l,hh,coverAt(o2+l.xz/${CLOUD_TILE}.),j<1?max(t*uPix,20.):999.)*s;s*=1.9;}
          float sig=.032; vec3 S=vec3(0.); float a=1.,b=1.;
          for(int k=0;k<3;k++){S+=uCloudSun*b*ph[k]*exp(-od*sig*a);a*=.26;b*=.6;}
          S*=1.-.55*exp(-de*sig*260.)*(1.-max(c,0.));                   // edges lit from behind the eye look darker
          S+=amb*(.30+.75*h)*mix(1.,.6,uFlat)+uAmbG*.3183*.45*(1.-h);
          float tr=exp(-de*sig*dt),w=o.a*(1.-tr); o.rgb+=S*w; o.a*=tr; sum+=t*w; wsum+=w;
        }
        tp=t;t+=dt;
      }
      if(wsum>0.){mid=sum/wsum; vec3 T=extinction(uCamAlt,d.y,mid); o.rgb=o.rgb*T+hazeAt(normalize(vec3(d.x,max(d.y,.012),d.z)))*(1.-T)*(1.-o.a);}
    }
  }
  if(uHist>0.){                                // carry the previous frame over, moved by the flight
    vec4 c=uPrevVP*vec4(d*min(mid,scene)+uMove,1.); vec2 u=c.xy/c.w*.5+.5;
    if(c.w>0.&&all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))){ vec4 p=texture(tPrev,u); o=mix(o,p,uHist); }
  }
  gl_FragColor=o;
}`;

// Ambient occlusion from the depth of the picture, once for the land and once for the cockpit
const AO_FRAG = /* glsl */`
precision highp sampler2D;
varying vec2 vUv; uniform sampler2D tDepth; uniform vec2 uNF,uTan; uniform float uRad,uGrow,uPow;
float lin(float z){return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));}
vec3 at(vec2 u){vec2 z0=vec2(textureSize(tDepth,0)); u=(floor(u*z0+.02)+.5)/z0; float z=lin(texture(tDepth,u).r);return vec3((u*2.-1.)*uTan*z,z);}
void main(){
  vec2 px=1./vec2(textureSize(tDepth,0)); vec3 p=at(vUv); if(p.z>uNF.y*.9||p.z>6000.){gl_FragColor=vec4(1.);return;}
  vec3 r=at(vUv+vec2(px.x,0.))-p,l=p-at(vUv-vec2(px.x,0.)),t=at(vUv+vec2(0.,px.y))-p,b=p-at(vUv-vec2(0.,px.y));
  vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b)); if(n.z>0.)n=-n;
  float R=max(uRad,p.z*uGrow),a=6.2832*fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))),s=0.,j=fract(a*7.7);
  for(int i=0;i<10;i++){
    float k=(float(i)+.3+.7*j)/10.,g=a+float(i)*2.39996; vec2 o=vec2(cos(g),sin(g))*k*R/p.z/uTan*.5;
    vec3 v=at(vUv+o)-p; float d2=dot(v,v); s+=max(0.,dot(v,n)-.07*R-p.z*px.y*2.*uTan.y/max(-n.z,.12))/(d2+.02*R*R)*R*max(0.,1.-d2/(R*R*1.5));
  }
  gl_FragColor=vec4(pow(clamp(1.-s*.16,0.,1.),uPow));
}`;
const AOBLUR_FRAG = /* glsl */`
precision highp sampler2D;
varying vec2 vUv; uniform sampler2D tDepth,tAO; uniform vec2 uNF;
float lin(float z){return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));}
void main(){ vec2 px=1./vec2(textureSize(tAO,0)); float z=lin(texture(tDepth,vUv).r),s=0.,w=0.;
  for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec2 u=vUv+(vec2(x,y)+.5)*px; float q=lin(texture(tDepth,u).r),k=max(0.,1.-abs(q-z)/(z*.03))+1e-4; s+=texture(tAO,u).r*k; w+=k;}
  gl_FragColor=vec4(s/w); }`;

const COMP_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tWorld,tCloud,tAO; uniform vec2 uLow; uniform float uHasCloud,uHasAO;
void main(){
  vec4 w=texture(tWorld,vUv); vec3 c=w.rgb;
  if(uHasAO>.5)c*=mix(1.,texture(tAO,vUv).r,.85*exp(-w.a*.55));
  if(uHasCloud>.5){
    vec2 p=vUv*uLow-.5,f=fract(p),b=floor(p); vec4 s=vec4(0.); float ws=0.;
    for(int j=0;j<2;j++)for(int i=0;i<2;i++){
      vec2 o=vec2(float(i),float(j)),u=(b+o+.5)/uLow; float z=texture(tWorld,u).a;
      float k=mix(1.-f.x,f.x,o.x)*mix(1.-f.y,f.y,o.y)/(.05+abs(log(max(z,1e-3)/max(w.a,1e-3)))); s+=texture(tCloud,u)*k; ws+=k;
    }
    s/=max(ws,1e-5); c=c*s.a+s.rgb;
  }
  gl_FragColor=vec4(clamp(c,0.,3000.),w.a);
}`;
const JOIN = /* glsl */`
uniform sampler2D tHdr,tNear,tNearAO; uniform float uHasNear,uNearAO;
vec3 join(vec2 u){ vec3 c=texture(tHdr,u).rgb; if(uHasNear>.5){vec4 n=texture(tNear,u); float ao=uNearAO>.5?texture(tNearAO,u).r:1.; c=c*(1.-min(n.a,1.))+max(n.rgb,0.)*mix(1.,ao,min(n.a,1.));} return c; }`;
const DOWN_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tSrc; uniform float uFirst,uExp; ${JOIN}
vec3 g(vec2 u){ if(uFirst<.5)return texture(tSrc,u).rgb; vec3 c=min(join(u)*uExp,vec3(160.)); return c/(1.+.06*max(c.r,max(c.g,c.b))); }
void main(){ vec2 p=uFirst>.5?1./vec2(textureSize(tHdr,0)):1./vec2(textureSize(tSrc,0));
  gl_FragColor=vec4(g(vUv)*.25+(g(vUv+p*vec2(1.5,.5))+g(vUv+p*vec2(-.5,1.5))+g(vUv+p*vec2(-1.5,-.5))+g(vUv+p*vec2(.5,-1.5)))*.1875,1.); }`;
const UP_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tSrc,tBase; uniform float uMix;
void main(){ vec2 p=1./vec2(textureSize(tSrc,0)); vec3 s=texture(tSrc,vUv).rgb*.25;
  for(int i=0;i<4;i++){vec2 o=vec2(i<2?1.:-1.,(i&1)==0?1.:-1.); s+=texture(tSrc,vUv+o*p).rgb*.0625+texture(tSrc,vUv+(i<2?vec2(o.y,0.):vec2(0.,o.y))*p).rgb*.125;}
  gl_FragColor=vec4(mix(texture(tBase,vUv).rgb,s,uMix),1.); }`;
/** Brightness of the picture, for the exposure: the logarithm of it, in bytes */
const METER_FRAG = /* glsl */`
varying vec2 vUv; uniform float uExp; ${JOIN}
void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++)c+=texture(tHdr,vUv+(vec2(i&1,i>>1)-.5)/vec2(48.,28.)).rgb*.25; gl_FragColor=vec4(clamp(log2(max(dot(c,vec3(.2126,.7152,.0722)),1e-6))/32.+.625,0.,1.)); }`;

const FINAL_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tBloom; uniform float uBloom,uTimeS,uAsp,uExp,uDark; ${JOIN}
float n1(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
// response of film: the ACES curve fitted by Stephen Hill
vec3 film(vec3 x){ x=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*x*1.05; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);
  x=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*x; float l=dot(x,vec3(.2126,.7152,.0722)); return clamp(mix(vec3(l),x,1.10),0.,1.); }
void main(){
  vec3 c=join(vUv)*uExp; vec3 b=texture(tBloom,vUv).rgb; c=mix(c,b,uBloom);
  vec2 q=(vUv-.5)*vec2(min(uAsp,1.9)/1.6,1.); c*=1.-.20*smoothstep(.12,.95,dot(q,q)*1.6);
  float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,l*vec3(.62,.82,1.3),uDark*.45*(1.-smoothstep(.0,.16,l)));      // the eye at night: little colour, a touch of blue
  gl_FragColor=vec4(film(c),1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb+=(n1(gl_FragCoord.xy+uTimeS*61.)-.5)*(1./255.+.010*(1.-gl_FragColor.g)*uDark);
}`;

export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setClearColor(0, 0); r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.near = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(62, 1, 1, 420000); this.nearCam = new THREE.PerspectiveCamera(62, 1, 0.04, 400);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.shadows = new SunShadows(r);
    this.vol = cloudVolume();
    const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending }), u = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }])), v2 = () => new THREE.Vector2();
    this.cloudU = { ...U, tWorld: { value: null }, tPrev: { value: null }, uVol: { value: this.vol }, uInvProj: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() }, uMove: { value: new THREE.Vector3() }, uCloudSun: { value: new THREE.Color() }, uPix: { value: 0.001 }, uSteps: { value: 40 }, uFrame: { value: 0 }, uHist: { value: 0 }, uFlat: { value: 0 }, uRes: { value: v2() } };
    const quad = (frag, un) => { const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat(frag, un)); q.frustumCulled = false; s.add(q); s.u = un; return s; };
    const near = this.nearU = u({ tHdr: null, tNear: null, tNearAO: null, uHasNear: 1, uNearAO: 0, uExp: 1 });
    this.cloudPass = quad(CLOUD_FRAG, this.cloudU); this.compPass = quad(COMP_FRAG, u({ tWorld: null, tCloud: null, tAO: null, uLow: v2(), uHasCloud: 1, uHasAO: 0 }));
    this.aoPass = quad(AO_FRAG, u({ tDepth: null, uNF: v2(), uTan: v2(), uRad: 1, uGrow: 0, uPow: 1 })); this.aoBlur = quad(AOBLUR_FRAG, u({ tDepth: null, tAO: null, uNF: v2() }));
    this.downPass = quad(DOWN_FRAG, { ...near, ...u({ tSrc: null, uFirst: 0 }) }); this.upPass = quad(UP_FRAG, u({ tSrc: null, tBase: null, uMix: 0.6 })); this.meterPass = quad(METER_FRAG, near);
    this.finalPass = quad(FINAL_FRAG, { ...near, ...u({ tBloom: null, uBloom: 0.05, uTimeS: 0, uAsp: 1.6 }), uDark: U.uNight });
    this.meterRT = new THREE.WebGLRenderTarget(24, 14, { depthBuffer: false }); this.meterPx = new Uint8Array(24 * 14 * 4); this.lum = null;
    /** the world behind the glass, for whoever wants to bend it: drops of rain on the windscreen */
    this.behind = { value: null };
    this.prevPos = new THREE.Vector3(); this.scale = 1; this.cloudScale = 0.5; this.samples = 4; this.w = this.h = 0; this.cloudsOn = true; this.ao = true; this.shadowSize = 1536; this.n = 0;
  }
  /** dpr: pixels of the landscape for one of the page; out: pixels of the picture; near: pixels of the cockpit, whose small print must stay sharp */
  resize(cw, ch, dpr, out = dpr, near = out) {
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(ch * dpr)), W0 = Math.max(2, Math.round(cw * out)), H0 = Math.max(2, Math.round(ch * out)), nw = Math.max(2, Math.round(cw * near)), nh = Math.max(2, Math.round(ch * near));
    const k = [w, h, W0, nw, this.scale, this.cloudScale, this.samples, this.ao, this.shadowSize].join(); if (k === this.key) return; this.key = k; this.w = w; this.h = h;
    this.r.setPixelRatio(1); this.r.setSize(W0, H0, false); this.shadows.resize(this.shadowSize);
    for (const t of this.all ?? []) { t.depthTexture?.dispose(); t.dispose(); }
    this.all = []; const T = (W, H, o = {}) => { const t = new THREE.WebGLRenderTarget(Math.max(1, Math.round(W)), Math.max(1, Math.round(H)), { type: THREE.HalfFloatType, depthBuffer: false, ...o }); this.all.push(t); return t; };
    const ww = Math.round(w * this.scale), hh = Math.round(h * this.scale), deep = (W, H, samples) => T(W, H, { samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(W, H, THREE.FloatType) });
    this.rt = deep(ww, hh, this.samples); this.nrt = deep(nw, nh, 4); this.hdr = T(ww, hh);
    this.ca = T(ww * this.cloudScale, hh * this.cloudScale); this.cb = T(ww * this.cloudScale, hh * this.cloudScale);
    const A = { type: THREE.UnsignedByteType }; if (this.ao) { this.ao0 = T(ww / 2, hh / 2, A); this.ao1 = T(ww / 2, hh / 2, A); this.ao2 = T(w / 2, h / 2, A); this.ao3 = T(w / 2, h / 2, A); }
    this.down = []; this.up = []; for (let i = 0, W = w / 2, H = h / 2; i < 7 && H > 4; i++, W /= 2, H /= 2) { this.down.push(T(W, H)); this.up.push(T(W, H)); }
    this.cloudU.uHist.value = 0; this.reset = true;
  }
  pass(p, rt, set) { for (const k in set) p.u[k].value = set[k]; this.r.setRenderTarget(rt); this.r.render(p, this.ortho); }
  occlusion(depth, cam, a, b, rad, grow, pow) {
    const t = Math.tan(cam.fov * Math.PI / 360), u = this.aoPass.u; u.uNF.value.set(cam.near, cam.far); u.uTan.value.set(t * cam.aspect, t); this.aoBlur.u.uNF.value.copy(u.uNF.value);
    this.pass(this.aoPass, a, { tDepth: depth, uRad: rad, uGrow: grow, uPow: pow }); this.pass(this.aoBlur, b, { tDepth: depth, tAO: a.texture }); return b.texture;
  }
  /** Average brightness seen, as a logarithm in base 2; bright patches weigh less than they would in a plain mean */
  measure(now) {
    const done = () => { let s = 0, n = 0; for (let y = 0; y < 14; y++) for (let x = 0; x < 24; x++) { const w = 1 - 0.5 * Math.hypot(x / 11.5 - 1, y / 6.5 - 1) / 1.42; s += w * this.meterPx[(y * 24 + x) * 4]; n += w; } this.lum = (s / n / 255 - 0.625) * 32; this.busy = false; };
    this.pass(this.meterPass, this.meterRT, {});
    if (now) { this.r.readRenderTargetPixels(this.meterRT, 0, 0, 24, 14, this.meterPx); done(); } else { this.busy = true; this.r.readRenderTargetPixelsAsync(this.meterRT, 0, 0, 24, 14, this.meterPx).then(done, () => { this.busy = false; }); }
  }
  render(exposure, cockpit = true) {
    const r = this.r, cam = this.cam, asp = this.w / this.h, nu = this.nearU; r.info.reset(); this.n++;
    for (const c of [cam, this.nearCam]) if (c.aspect !== asp) { c.aspect = asp; c.updateProjectionMatrix(); }
    cam.updateMatrixWorld(); this.nearCam.updateMatrixWorld();
    U.uCamXZ.value.set(((cam.position.x / CLOUD_TILE) % 1 + 1) % 1, ((cam.position.z / CLOUD_TILE) % 1 + 1) % 1);
    const was = this.reset; this.shadows.render(this.scene, cockpit ? this.near : null, cam, cam.position.clone().sub(this.nearCam.position), this.agl ?? 0, this.groundY ?? 0, was);
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, cam);
    const cu = this.cloudU, on = this.cloudsOn && U.uCloud.value.x > 0.01;
    if (on) {
      cu.uInvProj.value.copy(cam.projectionMatrixInverse); cu.uCamRot.value.setFromMatrix4(cam.matrixWorld);
      cu.uMove.value.copy(cam.position).sub(this.prevPos); cu.uFrame.value = (cu.uFrame.value + 1) % 64;
      cu.uPix.value = 2.2 * Math.tan(cam.fov * Math.PI / 360) / this.ca.height;
      this.pass(this.cloudPass, this.ca, { tWorld: this.rt.texture, tPrev: this.cb.texture, uHist: (this.seen = was || cu.uMove.value.length() > 400 ? 0 : (this.seen ?? 0) + 1) / (this.seen + 1) * (this.seen > 11 ? 0.92 * (this.seen + 1) / this.seen : 1) });
    }
    const ao = this.ao ? this.occlusion(this.rt.depthTexture, cam, this.ao0, this.ao1, 2.5, 0.022, 1.15) : null;
    this.compPass.u.uLow.value.set(this.ca.width, this.ca.height); this.pass(this.compPass, this.hdr, { tWorld: this.rt.texture, tCloud: this.ca.texture, tAO: ao, uHasCloud: +on, uHasAO: +!!ao });
    nu.tHdr.value = this.behind.value = this.hdr.texture; nu.tNear.value = this.nrt.texture; nu.uHasNear.value = +cockpit; nu.uExp.value = exposure;
    if (on) {
      const rot = cam.matrixWorldInverse.clone().setPosition(0, 0, 0); cu.uPrevVP.value.multiplyMatrices(cam.projectionMatrix, rot);
      [this.ca, this.cb] = [this.cb, this.ca]; this.prevPos.copy(cam.position);
    }
    this.reset = false;
    if (cockpit) { r.setRenderTarget(this.nrt); r.clear(); r.render(this.near, this.nearCam); nu.uNearAO.value = +this.ao; if (this.ao) nu.tNearAO.value = this.occlusion(this.nrt.depthTexture, this.nearCam, this.ao2, this.ao3, this.nearAO ?? 0.07, 0, 1.1); }
    if (was || (!this.busy && this.n % 6 === 0)) this.measure(was);
    // glare: light spilled around bright things, from the sun on the cowling to a lamp at night
    const D = this.down, L = D.length; D.forEach((t, i) => this.pass(this.downPass, t, { tSrc: i ? D[i - 1].texture : null, uFirst: +!i }));
    let b = D[L - 1]; for (let i = L - 2; i >= 0; i--) { this.pass(this.upPass, this.up[i], { tSrc: b.texture, tBase: D[i].texture, uMix: 0.62 }); b = this.up[i]; }
    this.pass(this.finalPass, null, { tBloom: b.texture, uBloom: 0.045 + 0.05 * U.uNight.value, uTimeS: this.n % 97 / 97, uAsp: asp });
  }
}
