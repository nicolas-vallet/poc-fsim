// Rendering of the outside world: land and sky in HDR, then ray-marched clouds at half size, then
// the final image with the film curve. The cockpit is drawn on top with its own short-range camera.
import * as THREE from 'three';
import { U, WORLD, CLOUD_TILE } from './atmosphere.js';
import { cloudVolume } from './noise.js';

const FULL = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

const CLOUD_FRAG = /* glsl */`
precision highp sampler3D;
${WORLD}
varying vec2 vUv; uniform sampler2D tWorld,tPrev; uniform sampler3D uVol; uniform mat4 uInvProj,uPrevVP; uniform mat3 uCamRot; uniform vec3 uMove;
uniform vec3 uCloudSun; uniform float uSteps,uFrame,uHist,uFlat; uniform vec2 uRes;
float density(vec3 q,float h,bool fine){       // q: metres around the camera, h: 0 base, 1 top
  vec2 uv=uCamXZ+q.xz/${CLOUD_TILE}.+uCloudOff;
  float c=cloudCover(uv); if(c<=0.)return 0.;
  float top=mix(.25+.75*c,1.,uFlat),prof=smoothstep(0.,.07,h)*smoothstep(top,top*.45,h);
  float d=c*prof; if(d<.02)return 0.;
  vec3 p=vec3(uv.x,0.,uv.y)*${CLOUD_TILE}./2600.; p.y=(q.y+uCamAlt)/2600.-uTime*.0012;
  float a=texture(uVol,p).r; d-=(1.-a)*mix(.62,.35,uFlat)*mix(1.,.6,h); if(d<=0.)return 0.;
  if(fine){float b=texture(uVol,p*4.7).g; d-=(1.-b)*.26*(1.-d);}
  return max(d,0.)*uCloud.w;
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
    t1=min(min(t1,scene),t0+mix(9000.,26000.,smoothstep(.3,.02,abs(d.y)))); 
    if(t1>t0){
      float n=uSteps,ign=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588,vec2(.06711056,.00583715))));
      float B=(t1-t0)/n,S0=max(B*.28,min(B,60.)),t=t0+B*ign,dt=B; int idle=9; float c=dot(d,uSunDir),sum=0.,wsum=0.;
      float ph[3]; ph[0]=mix(phM(c,.8),phM(c,-.2),.35);ph[1]=mix(phM(c,.45),phM(c,-.1),.4);ph[2]=.0796;
      vec3 amb=uAmb*.3183;
      for(int i=0;i<150;i++){
        if(t>t1||float(i)>=n*2.2||o.a<.02)break;
        vec3 q=d*t; q.y+=t*t*(1.-d.y*d.y)/(2.*RE); float h=(q.y-lo)/(hi-lo);
        float de=density(q,h,t<3e4);
        if(de>0.&&idle>6){idle=0;dt=S0;t=max(t0,t-B+S0*ign);continue;}            // found a cloud: step back and look closer
        if(de>0.)idle=0;else if(++idle>6)dt=B;
        if(de>0.){
          float od=0.,s=70.; vec3 l=q;
          for(int j=0;j<5;j++){l+=uSunDir*s;float hh=(l.y-lo)/(hi-lo);if(hh>1.||hh<0.)break;od+=density(l,hh,false)*s;s*=1.75;}
          float sig=.045; vec3 S=vec3(0.); float a=1.,b=1.;
          for(int k=0;k<3;k++){S+=uCloudSun*b*ph[k]*exp(-od*sig*a);a*=.28;b*=.55;}
          S+=amb*(.35+.65*h)*mix(1.,.55,uFlat)+uAmbG*.3183*.35*(1.-h);
          float tr=exp(-de*sig*dt),w=o.a*(1.-tr); o.rgb+=S*w; o.a*=tr; sum+=t*w; wsum+=w;
        }
        t+=dt;
      }
      if(wsum>0.){mid=sum/wsum; vec3 T=extinction(uCamAlt,d.y,mid); o.rgb=o.rgb*T+skyAt(normalize(vec3(d.x,max(d.y,.012),d.z)))*(1.-T)*(1.-o.a);}
    }
  }
  if(uHist>0.){                                // carry the previous frame over, moved by the flight
    vec4 c=uPrevVP*vec4(d*min(mid,scene)+uMove,1.); vec2 u=c.xy/c.w*.5+.5;
    if(c.w>0.&&all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))){ vec4 p=texture(tPrev,u); o=mix(o,p,uHist*(1.-smoothstep(.5,1.,abs(p.a-o.a)))); }
  }
  gl_FragColor=o;
}`;

const FINAL_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tWorld,tCloud; uniform vec2 uLow; uniform float uRain,uTimeS; uniform float uHasCloud;
void main(){
  vec4 w=texture(tWorld,vUv); vec3 c=w.rgb;
  if(uHasCloud>.5){
    vec2 p=vUv*uLow-.5,f=fract(p),b=floor(p); vec4 s=vec4(0.); float ws=0.;
    for(int j=0;j<2;j++)for(int i=0;i<2;i++){
      vec2 o=vec2(float(i),float(j)),u=(b+o+.5)/uLow; float z=texture(tWorld,u).a;
      float k=mix(1.-f.x,f.x,o.x)*mix(1.-f.y,f.y,o.y)/(.02+abs(log(max(z,1e-3)/max(w.a,1e-3)))); s+=texture(tCloud,u)*k; ws+=k;
    }
    s/=max(ws,1e-5); c=c*s.a+s.rgb;
  }
  c=max(c,0.); float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,1.32),0.);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.autoClear = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setClearColor(0, 0);
    this.scene = new THREE.Scene(); this.near = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(62, 1, 1, 420000); this.nearCam = new THREE.PerspectiveCamera(62, 1, 0.04, 400);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.vol = cloudVolume();
    const mat = (frag, uniforms, tm = false) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: tm });
    this.cloudU = { ...U, tWorld: { value: null }, tPrev: { value: null }, uVol: { value: this.vol }, uInvProj: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() }, uMove: { value: new THREE.Vector3() }, uCloudSun: { value: new THREE.Color() }, uSteps: { value: 40 }, uFrame: { value: 0 }, uHist: { value: 0 }, uFlat: { value: 0 }, uRes: { value: new THREE.Vector2() } };
    this.finalU = { tWorld: { value: null }, tCloud: { value: null }, uLow: { value: new THREE.Vector2() }, uHasCloud: { value: 1 } };
    const quad = (m) => { const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return s; };
    this.cloudPass = quad(mat(CLOUD_FRAG, this.cloudU)); this.finalPass = quad(mat(FINAL_FRAG, this.finalU, true));
    this.prevPos = new THREE.Vector3(); this.scale = 1; this.cloudScale = 0.5; this.samples = 4; this.w = this.h = 0; this.cloudsOn = true;
  }
  resize(w, h, dpr) {
    w = Math.max(2, Math.round(w * dpr)); h = Math.max(2, Math.round(h * dpr));
    const k = [w, h, this.scale, this.cloudScale, this.samples].join(); if (k === this.key) return; this.key = k; this.w = w; this.h = h;
    this.r.setPixelRatio(1); this.r.setSize(w, h, false);
    for (const t of [this.rt, this.ca, this.cb]) t?.dispose();
    const ww = Math.round(w * this.scale), hh = Math.round(h * this.scale);
    this.rt = new THREE.WebGLRenderTarget(ww, hh, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: new THREE.DepthTexture(ww, hh, THREE.FloatType) });
    const c = () => new THREE.WebGLRenderTarget(Math.max(1, Math.round(ww * this.cloudScale)), Math.max(1, Math.round(hh * this.cloudScale)), { type: THREE.HalfFloatType, depthBuffer: false });
    this.ca = c(); this.cb = c(); this.cloudU.uHist.value = 0; this.reset = true;
  }
  render(exposure, cockpit = true) {
    const r = this.r, cam = this.cam, asp = this.w / this.h;
    for (const c of [cam, this.nearCam]) if (c.aspect !== asp) { c.aspect = asp; c.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    U.uCamXZ.value.set(((cam.position.x / CLOUD_TILE) % 1 + 1) % 1, ((cam.position.z / CLOUD_TILE) % 1 + 1) % 1);
    r.toneMappingExposure = exposure;
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, cam);
    const cu = this.cloudU, on = this.cloudsOn && U.uCloud.value.x > 0.01;
    if (on) {
      cu.tWorld.value = this.rt.texture; cu.tPrev.value = this.cb.texture; cu.uInvProj.value.copy(cam.projectionMatrixInverse); cu.uCamRot.value.setFromMatrix4(cam.matrixWorld);
      cu.uMove.value.copy(cam.position).sub(this.prevPos); cu.uFrame.value = (cu.uFrame.value + 1) % 64; cu.uHist.value = this.reset || cu.uMove.value.length() > 400 ? 0 : 0.88;
      r.setRenderTarget(this.ca); r.render(this.cloudPass, this.ortho);
    }
    r.setRenderTarget(null); r.clear();
    this.finalU.tWorld.value = this.rt.texture; this.finalU.tCloud.value = this.ca.texture; this.finalU.uLow.value.set(this.ca.width, this.ca.height); this.finalU.uHasCloud.value = +on;
    r.render(this.finalPass, this.ortho);
    if (on) {
      const rot = cam.matrixWorldInverse.clone().setPosition(0, 0, 0); cu.uPrevVP.value.multiplyMatrices(cam.projectionMatrix, rot);
      [this.ca, this.cb] = [this.cb, this.ca]; this.reset = false; this.prevPos.copy(cam.position);
    }
    if (cockpit) { r.clearDepth(); this.nearCam.updateMatrixWorld(); r.render(this.near, this.nearCam); }
  }
}
