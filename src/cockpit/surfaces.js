// What the cabin is made of: grained plastic with wear, painted metal, and two kinds of glass, the
// windows (dust, scratches, drops of rain) and the front of the dials (reflections of the windows).
import * as THREE from 'three';
import { U, WORLD } from '../world/atmosphere.js';
import { cabinTexture } from '../world/noise.js';
import { WINDOWS } from './airframe.js';

export const CABIN = { value: null };
export const cabin = () => (CABIN.value ??= cabinTexture());

/**
 * Adds to a standard material what photographs show and plain colours do not: grain in the relief, uneven
 * gloss, dust in the hollows. It follows the shape itself, so nothing needs texture coordinates.
 * ambient: uniform that dims sky light indoors; code: more GLSL working on diffuseColor, roughnessFactor and vObj
 */
export function finish(m, { ambient = null, size = 0.085, bump = 0.00025, wear = 0.25, code = '', key = '', glow = false } = {}) {
  cabin();
  m.onBeforeCompile = (s) => {
    if (ambient) s.uniforms.uIn = ambient; s.uniforms.uCabin = CABIN;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj,vObjN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position;vObjN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vObj,vObjN; uniform sampler2D uCabin; ${ambient ? 'uniform float uIn;' : ''}
      vec4 cab(float k){ vec3 a=abs(vObjN),p=vObj/k; return a.x>a.y&&a.x>a.z?texture2D(uCabin,p.zy):a.y>a.z?texture2D(uCabin,p.xz):texture2D(uCabin,p.xy); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      vec4 cg=cab(${size.toFixed(4)}),cs=cab(.61); diffuseColor.rgb*=1.+(cs.g-.5)*${(wear * 1.1).toFixed(3)}+(cg.r-.5)*${(bump * 420).toFixed(3)}; diffuseColor.rgb+=(cs.b*.06+cab(.23).a*.05)*${wear.toFixed(3)}; roughnessFactor=clamp(roughnessFactor*(1.+(cs.g-.5)*${(wear * 1.3).toFixed(3)})-cs.b*${(wear * 0.5).toFixed(3)},.04,1.);
      ${code}`)
      .replace('#include <emissivemap_fragment>', glow ? '#include <emissivemap_fragment>\n{ vec3 gl=texture2D(emissiveMap,vEmissiveMapUv).rgb; float gm=max(gl.r,max(gl.g,gl.b)),gn=min(gl.r,min(gl.g,gl.b)); totalEmissiveRadiance*=.07+smoothstep(.26,.5,gm)*(1.+2.2*smoothstep(.3,.7,gm-gn)); }' : '#include <emissivemap_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float h=cg.r*${bump.toFixed(6)}; vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx); float det=dot(sx,r1); vec3 gr=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); normal=normalize(abs(det)*normal-gr); }`);
    if (ambient) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=uIn; reflectedLight.indirectSpecular*=uIn*.6;');
  };
  m.customProgramCacheKey = () => ['finish', !!ambient, size, bump, wear, key].join(); return m;
}

const VERT = 'varying vec3 vRel,vP,vW;varying vec2 vU;varying vec4 vS;void main(){vP=position;vU=uv;vW=normalize(mat3(modelMatrix)*normal);vec4 q=modelViewMatrix*vec4(position,1.);vRel=q.xyz*mat3(viewMatrix);gl_Position=projectionMatrix*q;vS=gl_Position;}';
const over = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };

/** live: { uSunIn, uOut, uSpeed, uRain } shared uniforms; behind: the picture of the world; windows: GLSL of cut(), front: GLSL test of the windscreen */
export function windowGlass(live, behind, windows = WINDOWS, front = 'vP.z<.75') {
  cabin();
  return new THREE.ShaderMaterial({ ...over, side: THREE.DoubleSide, uniforms: { ...U, ...live, uCabin: CABIN, tBehind: behind }, vertexShader: VERT, fragmentShader: /* glsl */`
${WORLD}
${windows}
varying vec3 vRel,vP,vW; varying vec4 vS; uniform sampler2D uCabin,tBehind; uniform float uSunIn,uOut,uSpeed,uRain,uFlow;
float h1(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
vec3 beads(vec2 p,float cell,float seed){                 // drops that land, sit, then go: slope in xy, cover in z
  vec2 i=floor(p/cell),f=fract(p/cell); float a=h1(i+seed),b=h1(i+seed+5.3),life=fract(uTime*(.10+.16*a)+b); vec2 c=vec2(a,b)*.5+.25; float r=(.10+.20*h1(i+seed+9.1))*smoothstep(1.,.75,life)*step(h1(i+floor(uTime*(.10+.16*a)+b)+seed),uRain*.95);
  vec2 d=f-c; d.y*=.85; float q=length(d)/max(r,1e-3); return q<1.?vec3(d/max(r,1e-3)*q,1.)*vec3(1.,1.,smoothstep(1.,.8,q)):vec3(0.);
}
vec3 streaks(vec2 p,float w,float seed){                     // rivulets pushed by the air
  float x=p.x/w+.35*sin(p.y*23.+seed)+.15*sin(p.y*61.); float i=floor(x),a=h1(vec2(i,seed)),f=fract(x)-.5,y=p.y*(5.+4.*a)-uFlow*(.6+.8*a)-a*9.,k=fract(y),on=step(h1(vec2(i+floor(y)*3.1,seed+2.)),uRain*.55);
  float body=smoothstep(.0,.12,k)*smoothstep(.16,.13,k),tail=smoothstep(.14,1.,1.-k+.14)*step(.14,k)*.35,r=max(body,tail)*.34,q=abs(f)/max(r,1e-3); return on*(q<1.&&r>.03?vec3(f/max(r,1e-3)*q,0.,smoothstep(1.,.7,q)):vec3(0.));
}
void main(){
  if(cut(vP)>0.)discard; float D=length(vRel); vec3 v=vRel/D,n=normalize(vW); if(dot(n,v)>0.)n=-n;
  float F=.04+.96*pow(1.-max(dot(-v,n),0.),5.); vec3 r=reflect(v,n); bool front=${front}; vec2 p=front?vec2(vP.x,(vP.y-1.05)*1.25):vec2(vP.z,vP.y);
  vec4 a=texture(uCabin,p/.52),b=texture(uCabin,p.yx/.31+.4); float edge=exp(cut(vP)*26.);
  float dirt=.012*a.g*a.g+.10*a.b*b.b+.05*a.b+.10*b.a+.06*edge*a.g; if(front)dirt+=.010*smoothstep(.55,.8,b.g);
  vec3 col; float al;
  if(uOut>.5){ col=skyAt(normalize(vec3(r.x,abs(r.y)+.01,r.z)))*F*.9+uSunCol*uSunIn*pow(max(dot(r,uSunDir),0.),900.)*F*60.; al=.16+.5*F; }
  else {
    float c=max(dot(v,uSunDir),0.); vec3 glow=uSunCol*uSunIn*(.55*pow(c,40.)+.16*pow(c,6.)+.012)+uAmb*.10; col=glow*dirt*1.6; al=.03+dirt*.35;
  }
  if(uRain>.01&&uOut<.5){
    vec3 w=beads(p,.011,1.)+beads(p+.37,.006,7.); vec3 s=streaks(front?p:p.yx,front?.016:.008,3.); if(!front)w*=.8; if(s.z>.1)w=s; w.z=min(w.z,1.);
    if(w.z>.02){ vec2 u=vS.xy/vS.w*.5+.5; vec3 bent=texture(tBehind,clamp(u-w.xy*vec2(.055,.11),.002,.998)).rgb; float rim=dot(w.xy,w.xy); bent=mix(bent*(1.-.45*rim),uAmb*.3,.10)+uSunCol*uSunIn*pow(max(0.,dot(normalize(vec3(-w.x,.5-w.y,.7)),vec3(0.,.6,.8))),60.)*.05; col=mix(col,bent,w.z); al=mix(al,1.,w.z); }
  }
  gl_FragColor=vec4(col,al);
}` });
}

/** The front of an instrument: a dark mirror of the windows behind the pilot, a little dust */
export function dialGlass(live) {
  cabin();
  return new THREE.ShaderMaterial({ ...over, uniforms: { ...U, ...live, uCabin: CABIN }, vertexShader: VERT.replace('vP=position', 'vP=(modelMatrix*vec4(position,1.)).xyz'), fragmentShader: /* glsl */`
${WORLD}
varying vec3 vRel,vP,vW; varying vec2 vU; uniform sampler2D uCabin; uniform float uSunIn; uniform mat3 uBody;
float box(vec2 p,vec2 a,vec2 b,float s){vec2 q=smoothstep(a-s,a+s,p)*smoothstep(b+s,b-s,p);return q.x*q.y;}
void main(){
  vec3 v=normalize(vRel),n=normalize(vW); vec2 e=vU*2.-1.; n=normalize(n+(vec3(e.x,0.,0.)+vec3(0.,e.y,0.))*.05); vec3 r=reflect(v,n),l=uBody*r;       // l: in the axes of the cabin, x right, y up, z aft
  float F=.045+.955*pow(1.-max(dot(-v,n),0.),5.),w=0.;
  if(l.z>0.){ float t=.56/max(abs(l.x),.02); vec2 q=vec2(l.z*t,l.y*t); w=box(q,vec2(.10,.13),vec2(1.0,.58),.05)+box(q,vec2(1.1,.16),vec2(1.9,.56),.05); w+=box(vec2(l.x,l.y)/max(l.z,.05),vec2(-.16,.06),vec2(.16,.22),.02)*.8; }
  vec4 a=texture(uCabin,vP.xy/.16); vec3 sky=skyAt(normalize(vec3(r.x,abs(r.y)+.02,r.z)));
  vec3 col=F*(sky*min(w,1.)*.9+uAmb*.02)+(uAmb*.05+uSunCol*uSunIn*.02)*(a.a*.10+a.b*.05+a.g*a.g*.018); gl_FragColor=vec4(col,F*.5);
}` });
}
