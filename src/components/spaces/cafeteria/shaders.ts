import { EDGE, ROUND, SLIT } from "./plan";
import { TEAR, TEAR_REACH } from "./hole";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";

/** A number as GLSL wants it. */
const f = (n: number) => `(${Number.isInteger(n) ? `${n}.` : n})`;

export const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

export const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uView,uFilm,uRound,uSlit;
uniform sampler2D uPane,uDark; // at the last window, with the lamps and without
uniform sampler2D uHub,uStrip,uNoise;
uniform highp sampler2D uTear,uFrame;
uniform vec2 uRes; uniform float uDpr;
uniform vec2 uHole;      // the middle of the hole, CSS pixels
uniform float uK,uNear;  // CSS pixels for a picture pixel, now and once inside
uniform float uOpen,uClose,uShut;
uniform float uAway;     // the frame has passed the eyes: 1, or larger than the window
uniform float uPaper;    // 0: the frame has dissolved
uniform float uSides;    // the paper comes in from the sides
uniform vec3 uBlend;     // from the hole, on the way, from the table
uniform float uSeen;     // 0: only the slit, as in the hub
uniform vec2 uCover;     // tangents that the flat pictures cover
uniform float uFocal; uniform vec2 uUp,uTurn;
uniform float uGlare,uLids;
uniform float uAt;       // 0: at the table, 1: at the last window
uniform vec2 uTurnAt;    // where one looks from there
uniform float uLamps,uEyes; // the light, and how far the eyes are used to the dark
uniform float uOff;      // 1: the lamps are off, also behind the strip
uniform vec3 uBehind;    // light of the room on the back of the paper
uniform vec3 uPress;     // where the paper is touched, and how much
uniform float uHubLod;
out vec4 o;

const vec2 PIC=vec2(${f(PICTURE_W)},${f(PICTURE_H)});
const vec3 PAGE=vec3(.00972,.00972,.01096);
const vec2 HALF=vec2(${f(ROUND.yaw)},${f(ROUND.pitch)});
const vec2 SLIT=vec2(${f(SLIT.w / 2)},${f(SLIT.h / 2)});

vec3 dec(vec3 c){ return mix(c/12.92,pow((max(c,vec3(0.))+.055)/1.055,vec3(2.4)),step(.04045,c)); }
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
uvec3 pcg(uvec3 v){
  v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
  v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v;
}
vec3 rnd(ivec3 p){ return vec3(pcg(uvec3(p+ivec3(4096)))&0xffffu)/65535.; }

// ---------- THE ROOM ----------

// Eyes that come out of the dark: everything is pale, and nothing is white.
vec3 glare(vec3 c){
  vec3 x=c*(1.+2.6*uGlare)+.05*uGlare;
  return mix(c,.86*(1.-exp(-x/.86)),uGlare);
}

// Around the eye and up, in radians.
vec2 angles(vec2 px,vec2 turn){
  vec2 t=(px-uHole)/uFocal; t.y=-t.y;
  float s=sin(turn.y),c=cos(turn.y);
  vec3 d=vec3(t.x,s+t.y*c,c-t.y*s);
  return vec2(atan(d.x,d.z)+turn.x,atan(d.y,length(d.xz)));
}

vec2 onRound(vec2 px,vec2 turn){ return .5+.5*angles(px,turn)/HALF*vec2(1.,-1.); }

// Out of the light one sees nothing. Then what is bright comes first: the lit
// window, the sky, the snow, and the walls of the room last of all.
vec3 pane(vec2 px){
  vec2 u=onRound(px,uTurnAt);
  vec3 c=texture(uPane,u).rgb*uLamps;
  if(uEyes>0.&&uLamps<1.){
    vec3 d=texture(uDark,u).rgb;
    float l=max(d.r,max(d.g,d.b));
    c+=d*pow(uEyes,1.+5.*(1.-smoothstep(0.,.45,l)))*(1.-uLamps);
  }
  return c;
}

vec3 room(vec2 px,vec2 P){
  vec3 c=vec3(0.);
  if(uSeen>0.){
    if(uBlend.z<1.){
      vec2 t=(px-uHole)/uFocal*vec2(1.,-1.)+uUp;
      vec2 u=vec2(.5+.5*t.x/uCover.x,.5-.5*t.y/uCover.y);
      if(uBlend.x>0.) c+=uBlend.x*texture(uView,u).rgb;
      if(uBlend.y>0.) c+=uBlend.y*dec(texture(uFilm,u).rgb);
    }
    if(uBlend.z>0.){
      vec3 r=vec3(0.);
      if(uAt<1.) r+=(1.-uAt)*texture(uRound,onRound(px,uTurn)).rgb;
      if(uAt>0.) r+=uAt*pane(px);
      c+=uBlend.z*r;
    }
    c=glare(c);
  }
  // This one already has its glare. The tear is never larger than it.
  if(uSeen<1.){
    vec3 s=texture(uSlit,.5+.5*P/SLIT).rgb;
    if(uOff>0.){ vec3 e=enc(s); s=mix(s,dec(e*e*vec3(.10,.12,.14)+vec3(.010,.012,.014)),uOff); } // as the hub does
    c=mix(s,c,uSeen);
  }
  return c;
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
    vec2 win=uRes/uDpr,at=.5+(px/win-.5)/uAway;
    float a=d-pow(uOpen,1.6)*length(win)*.62*uAway,b=(texture(uFrame,at).r-(1.-uOpen)*(1.-uOpen)*200.)*uAway;
    float k=60.*(1.-uOpen)+.01,h=max(k-abs(a-b),0.)/k;
    d=max(a,b)+h*h*k*.25;
  }
  // Fixed to the paper, in pixels of the paper once it is close.
  vec2 g=P*uNear/uAway;
  d/=uAway;
  float paper=uPaper;

  if(uSides>0.){
    // The wall one came through. It stands still, and one turns towards it.
    vec2 a=angles(px,uTurn)*vec2(1.,-1.); float s=sign(a.x);
    vec2 q=vec2(a.x*uFocal,a.y*uFocal);
    float e=46.*(texture(uNoise,vec2(.2+.3*s,q.y/900.)).g-.5)+34.*(texture(uNoise,vec2(.7+.2*s,q.y/260.)).r-.5);
    float side=(abs(a.x)-${f(EDGE)})*uFocal+e;
    if(side>d||paper<1.){
      d=side; g=q; paper=1.;
      P=vec2(s*(26.+(q.x*s-${f(EDGE)}*uFocal)/uNear),q.y/uNear);
      tear=30.;
    }
  }

  vec2 away=px-uPress.xy;
  float push=uPress.z*exp(-dot(away,away)/(120.*120.));
  float u=d/near-24.*push;

  vec4 n1=texture(uNoise,g/640.),n2=texture(uNoise,g/310.+.37);
  float fine=n2.b*2.-1.,mid=n2.g*2.-1.;
  // Close enough to be out of focus.
  float soft=max(2.6,.7/near)+9.*(uAway-1.)*(1.-uSides);
  float e0=((4.+22.*uOpen*(1.-uOpen))*mid+3.*fine)*uClose;
  float solid=smoothstep(-soft,soft,u-e0);

  vec3 inside=vec3(0.),c=vec3(0.);
  if(solid*paper<1.) inside=room(px,P)*uLids;
  if(solid>0.){
    // A little ragged when it is close: the picture has no more to give.
    vec3 far=wall(P+uClose*vec2(1.1*mid+.7*fine,1.1*(n1.a*2.-1.)+.7*(n2.a*2.-1.)),tear);
    if(uClose>0.){
      float e1=13.+30.*(n1.r-.5)+4.*mid+3.*fine,e2=max(e1+5.,31.+58.*(n1.g-.5)+7.*mid+3.*fine);
      float fibre=.78+.44*n2.a,front=mix(1.,.034,uClose);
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
  c=mix(inside,c,solid*paper);
  vec3 h=rnd(ivec3(gl_FragCoord.xy,7));
  o=vec4(enc(c)+(h.x+h.y-1.)/255.,1.);
}`;
