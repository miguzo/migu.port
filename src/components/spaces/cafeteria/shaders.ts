import { CELL, MOUTH } from "./standins-outside";
import { EYE, OUTSIDE, PERSON } from "./plan";
import { TEAR, TEAR_REACH } from "./hole";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";

/** A number as GLSL wants it. */
const f = (n: number) => `(${Number.isInteger(n) ? `${n}.` : n})`;

export const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

export const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uRow0,uRow1,uRow2,uRow3,uMachine,uSnow,uGlass,uOutside,uPerson;
uniform sampler2D uHub,uStrip,uNoise;
uniform highp sampler2D uTear,uFrame;
uniform vec2 uRes; uniform float uDpr;
uniform vec2 uHole;      // the middle of the hole, CSS pixels
uniform float uK,uNear;  // CSS pixels for a picture pixel, now and once inside
uniform float uOpen,uClose,uDazzle,uShut;
uniform vec2 uCover;     // tangents that the pictures cover
uniform float uFocal,uLean; uniform vec2 uLook;
uniform vec4 uRows; uniform float uExposure,uLids;
uniform vec3 uBehind;    // light of the room on the back of the paper
uniform vec3 uPress;     // where the paper is touched, and how much
uniform vec2 uShift;     // the paper is close: it moves more than the room
uniform float uTime,uHubLod; uniform vec2 uPose; uniform float uPoseMix;
out vec4 o;

const vec2 PIC=vec2(${f(PICTURE_W)},${f(PICTURE_H)});
const vec3 PAGE=vec3(.00972,.00972,.01096);
const vec3 COLD=vec3(.787,.922,1.);
const vec2 LEAN=vec2(0.,-.035);

vec3 dec(vec3 c){ return mix(c/12.92,pow((max(c,vec3(0.))+.055)/1.055,vec3(2.4)),step(.04045,c)); }
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
uvec3 pcg(uvec3 v){
  v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
  v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v;
}
vec3 rnd(ivec3 p){ return vec3(pcg(uvec3(p+ivec3(4096)))&0xffffu)/65535.; }

// ---------- OUTSIDE ----------

// Flakes on one sheet of air, z metres away.
float flakes(vec2 t,float z,int id,float pixel){
  float c=.2+.045*(z-14.);
  vec2 p=t*z;
  p.y+=uTime*(.52+.1*sin(float(id)*2.1));
  p.x+=uTime*.07+.09*sin(uTime*.45+float(id)*1.7+p.y*1.1);
  ivec2 i=ivec2(floor(p/c)); vec2 g=fract(p/c);
  vec3 h=rnd(ivec3(i,id));
  if(h.z>.44) return 0.;
  float r=.0055+.008*fract(h.z*17.3),w=pixel*z,rr=max(r,w*.8);
  float d=length((g-(.2+.6*h.xy))*c);
  return clamp((rr-d)/w+.5,0.,1.)*r*r/(rr*rr);
}

vec4 pose(vec2 q,float i){
  vec2 c=vec2(mod(i,4.),floor(i/4.));
  return texture(uPerson,(c+q)/4.);
}

vec3 outside(vec2 t,float pixel){
  vec2 u=vec2((t.x-${f(OUTSIDE.x0)})/${f(OUTSIDE.x1 - OUTSIDE.x0)},(${f(OUTSIDE.y1)}-t.y)/${f(OUTSIDE.y1 - OUTSIDE.y0)});
  vec3 c=texture(uOutside,clamp(u,0.,1.)).rgb;
  vec3 flake=vec3(.50,.63,.86);
  // The lamp to the left lights the snow around it.
  flake*=.75+1.1*exp(-dot(t-vec2(-.2,.09),t-vec2(-.2,.09))*90.);
  float s=0.;
  s+=flakes(t,31.,6,pixel)*.45; s+=flakes(t,25.,5,pixel)*.55; s+=flakes(t,20.,4,pixel)*.7; s+=flakes(t,16.8,3,pixel)*.8;
  c=mix(c,flake,min(1.,s));

  // Somebody, and their breath.
  vec2 m=vec2(t.x*${f(PERSON.z)}-${f(PERSON.x)},${f(EYE[1])}+t.y*${f(PERSON.z)});
  m.x-=sin(uTime*.62)*.006*m.y;
  vec2 q=vec2(m.x/${f(CELL.w)}+.5,1.-(m.y+${f(CELL.foot)})/${f(CELL.h)});
  if(q.x>.004&&q.x<.996&&q.y>.004&&q.y<.996){
    vec4 a=mix(pose(q,uPose.x),pose(q,uPose.y),uPoseMix);
    c=c*(1.-a.a)+a.rgb*1.12;
  }
  float age=mod(uTime,3.9);
  if(age<2.4&&uTime>0.){
    vec2 b=m-vec2(${f(MOUTH.x)}+.03+.075*age,${f(MOUTH.y)}+.015+.05*age);
    float r=.03+.075*age;
    float v=exp(-dot(b,b)/(r*r))*(1.-age/2.4)*smoothstep(0.,.3,age);
    v*=.5+.8*texture(uNoise,b*.9+vec2(uTime*.02,0.)).g;
    c=mix(c,vec3(.42,.52,.70),clamp(v*.42,0.,1.));
  }
  s=flakes(t,14.7,2,pixel)+flakes(t,14.35,1,pixel);
  return mix(c,flake*1.15,min(1.,s)*.92);
}

// ---------- THE ROOM ----------

vec3 room(vec2 px){
  vec2 t=(px-uHole)/uFocal; t.y=-t.y;
  t=LEAN+(t-LEAN)/uLean+uLook;
  vec2 u=vec2(.5+.5*t.x/uCover.x,.5-.5*t.y/uCover.y);
  vec3 c=texture(uRow0,u).rgb*uRows.x+texture(uRow1,u).rgb*uRows.y
        +texture(uRow2,u).rgb*uRows.z+texture(uRow3,u).rgb*uRows.w;
  // Always there. It is the eye that has to find it.
  c+=texture(uMachine,u).rgb*.115+texture(uSnow,u).rgb*.078;
  float see=texture(uGlass,u).r;
  // Against a bright reflection the eye gives up a little sooner than a camera.
  if(see>.004) c+=outside(t,1./(uFocal*uLean*uDpr))*see*min(.1,.055+.011*(uExposure-1.));
  c*=uExposure;
  return mix(c,.72+.28*(1.-exp(-(c-.72)/.28)),step(.72,c));
}

// ---------- THE WALL AND ITS PAPER ----------

// The strip is painted over the picture. Not where the tear itself is: what
// the hub shows there is the light, and the light is behind now.
vec3 wall(vec2 P,float tear){
  vec2 u=(P+vec2(${f(TEAR.x)},${f(TEAR.y)}))/PIC;
  if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) return PAGE;
  vec4 s=texture(uStrip,u)*smoothstep(-.5,1.5,tear);
  return dec(enc(textureLod(uHub,u,uHubLod).rgb)*(1.-s.a)+s.rgb);
}

void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
  vec2 P=(px-uHole)/uK;
  float near=uK/uNear;

  float tear=texture(uTear,.5+.5*P/vec2(${f(TEAR_REACH.x)},${f(TEAR_REACH.y)})).r;
  // Past the edge of that field the distance keeps growing.
  tear+=length(max(abs(P)-vec2(${f(TEAR_REACH.x)},${f(TEAR_REACH.y)}),0.));
  float d=(tear+uShut)*uK;
  if(uOpen>0.){
    // It tears further from where it is, and stops at the frame.
    vec2 win=uRes/uDpr;
    float a=d-pow(uOpen,1.6)*length(win)*.62,b=texture(uFrame,(px+uShift)/win).r-(1.-uOpen)*(1.-uOpen)*200.;
    float k=60.*(1.-uOpen)+.01,h=max(k-abs(a-b),0.)/k;
    d=max(a,b)+h*h*k*.25;
  }
  vec2 away=px-uPress.xy;
  float push=uPress.z*exp(-dot(away,away)/(120.*120.));
  float u=d/near-24.*push;

  // Fixed to the paper, in pixels of the paper once it is close.
  vec2 g=(P+uShift/uK*uOpen)*uNear;
  if(uTime>0.) u+=1.6*uClose*sin(uTime*1.1+g.x*.006)*sin(uTime*.7+g.y*.009);
  vec4 n1=texture(uNoise,g/640.),n2=texture(uNoise,g/310.+.37);
  float fine=n2.b*2.-1.,mid=n2.g*2.-1.;
  // Close enough to be out of focus.
  float soft=max(2.6,.7/near);
  float e0=((4.+22.*uOpen*(1.-uOpen))*mid+3.*fine)*uClose;
  float solid=smoothstep(-soft,soft,u-e0);

  vec3 inside=vec3(0.),c=vec3(0.);
  if(solid<1.){
    inside=uDazzle<1.?room(px)*uLids:vec3(0.);
    inside=mix(inside,COLD*.72,uDazzle);
  }
  if(solid>0.){
    // A little ragged when it is close: the picture has no more to give.
    vec3 far=wall(P+uClose*vec2(1.1*mid+.7*fine,1.1*(n1.a*2.-1.)+.7*(n2.a*2.-1.)),tear);
    if(uClose>0.){
      float e1=13.+30.*(n1.r-.5)+4.*mid+3.*fine,e2=max(e1+5.,31.+58.*(n1.g-.5)+7.*mid+3.*fine);
      float fibre=.78+.44*n2.a,front=mix(1.,.042,uClose);
      vec3 behind=uBehind*(1.+1.4*push);
      // White paper, then card, then the poster: what is left in the hub.
      vec3 a0=vec3(.80,.775,.70)*fibre,a1=vec3(.33,.27,.20)*fibre;
      vec3 a2=(far+vec3(.075,.052,.026)*uClose)*(.75+.5*n1.a)*fibre;
      vec3 c0=a0*(front*.7*vec3(.8,.9,1.)+behind*vec3(1.,.88,.68)*(.12+.48*exp(-max(u-e0,0.)/11.)));
      vec3 c1=a1*(front*.8+behind*vec3(1.,.74,.46)*(.05+.24*exp(-max(u-e1,0.)/9.)));
      vec3 c2=a2*(front+behind*vec3(1.,.62,.3)*.10*exp(-max(u-e2,0.)/16.));
      // The very edge is loose fibre, and the light comes straight through.
      c0+=behind*vec3(1.,.95,.86)*.34*exp(-abs(u-e0)/2.6)*(.4+1.2*n2.b);
      // Each layer lies in the thin shadow of the one in front of it.
      c0*=mix(.5,1.,smoothstep(0.,5.,e1-u));
      c1*=mix(.4,1.,smoothstep(0.,6.,e2-u));
      c=mix(c0,c1,smoothstep(-soft*.7,soft*.7,u-e1));
      c=mix(c,c2,smoothstep(-soft*.8,soft*.8,u-e2));
      c=mix(far,c,uClose);
    } else c=far;
  }
  c=mix(inside,c,solid);
  vec3 h=rnd(ivec3(gl_FragCoord.xy,int(uTime*30.)&255));
  o=vec4(enc(c)+(h.x+h.y-1.)/255.,1.);
}`;
