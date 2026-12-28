import { FACE, FACE_CENTRE, SEAM, VEILED } from "./standins";
import { MAX_PUFFS, RUN_S } from "./surface";

/*
 * Two textures hold the state of the glass.
 * fog:   r how much fog. It stays until somebody wipes it
 *        g how much of it a hand has left where it went, 1 where none went
 * marks: r what a finger wiped, g how open that is, until a new breath
 *        b where water ran, a how fresh that is
 * A wiped mark is stored as a soft cone (1 on the line, 0.41 at the edge of the
 * finger), so its edge stays sharp at any screen size.
 *
 * A third one, drawn again for every picture, holds the water that stands on it:
 * r the sum of all drops, g the same times their size. Where the sum is above
 * WATER_EDGE there is water, so two drops that come close flow into each other.
 */

export const FULL = `#version 300 es
in vec2 a; out vec2 v; void main(){ v=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;

const WIPED = `
float wiped(float m){ return smoothstep(.35,.49,m); }`;

/** How much brighter she is up close than in the hub picture. Her light, not her. */
export const HER_LIGHT = 1.9;

const WATER_EDGE = 0.3;
/** The largest drop the water texture can hold, in pixels. */
const WATER_SIZE = 24;

/** Breath, and the runs closing. */
export const STEP = `#version 300 es
precision highp float;
uniform sampler2D uFog,uMarks,uNoise;
uniform vec2 uPane; uniform float uDry,uDt,uFirst,uFresh;
uniform vec4 uBlow; uniform float uRate,uGentle;
in vec2 v; layout(location=0) out vec4 oFog; layout(location=1) out vec4 oMarks;
void main(){
  if(uFirst>.5){ oFog=vec4(uFresh,1.,0.,0.); oMarks=vec4(0.); return; }
  vec2 p=v*uPane; vec4 f=texture(uFog,v),m=texture(uMarks,v);
  if(uRate>0.){
    vec4 n=texture(uNoise,p/310.),n2=texture(uNoise,p.yx/470.+.37);
    n=mix(n,n2,vec4(.35,.35,0.,0.));
    // Distance to the mouth, made uneven. 1 is the rim of the breath.
    float e=length((p-uBlow.xy)/max(uBlow.zw,vec2(1.)))+(n.r-.5)*.20+(n.g-.5)*.12+(n.b-.5)*.07;
    float in1=1.-smoothstep(.30,1.10,e);
    float cap=in1*(.70+.30*n.r+.08*n.b);
    f.r+=max(0.,min(f.r+uRate*uDt,cap)-f.r);
    // A new breath covers what was there.
    float over=uRate*uDt*smoothstep(0.,.4,in1)*(1.-uGentle);
    m.g=max(0.,m.g-over*.8); m.a=max(0.,m.a-over*.6); f.g=min(1.,f.g+over*.5);
  }
  if(uDry>0.) m.a=max(0.,m.a-uDry/${RUN_S.toFixed(1)});
  m.r*=step(.0005,m.g); m.b*=step(.0005,m.a);
  oFog=f; oMarks=m;
}`;

/** Fingers and runs, many at once. */
export const STAMP_VERT = `#version 300 es
in vec4 aLine; in vec4 aKind; uniform vec2 uPane;
out vec2 vP; flat out vec4 vLine; flat out vec4 vKind;
void main(){
  vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)),d=aLine.zw-aLine.xy; float l=length(d);
  vec2 u=l>1e-4?d/l:vec2(1.,0.),w=vec2(-u.y,u.x); float R=max(aKind.x,aKind.y)*1.7+1.;
  vP=mix(aLine.xy-u*R,aLine.zw+u*R,c.x)+w*R*(c.y*2.-1.);
  vLine=aLine; vKind=aKind; gl_Position=vec4(vP/uPane*2.-1.,0.,1.);
}`;
export const STAMP_FRAG = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vLine; flat in vec4 vKind; out vec4 o;
void main(){
  vec2 d=vLine.zw-vLine.xy; float t=clamp(dot(vP-vLine.xy,d)/max(dot(d,d),1e-4),0.,1.);
  float r=mix(vKind.x,vKind.y,t),s=length(vP-vLine.xy-d*t);
  float m=max(0.,1.-s/(1.7*r)),on=step(.12,m);
  o=vKind.z<.5?vec4(m,on,0.,0.):vec4(0.,0.,m,on*vKind.w);
}`;

/** What a hand leaves of the fog: fine streaks along its way. A second pass leaves less. */
export const FILM_FRAG = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vLine; flat in vec4 vKind; out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float soft(vec2 p){ vec2 i=floor(p),f=p-i; f*=f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y); }
void main(){
  vec2 d=vLine.zw-vLine.xy,q=vP-vLine.xy; float l=length(d); vec2 u=l>1e-4?d/l:vec2(1.,0.);
  float a=dot(q,u),t=clamp(a/max(l,1e-4),0.,1.),r=mix(vKind.x,vKind.y,t),s=length(q-d*t)/r;
  if(s>1.3) discard;
  float side=dot(q,vec2(-u.y,u.x)),way=vKind.w+a,seed=vKind.z*61.;
  float fine=soft(vec2(side/1.7+seed,way/52.)),broad=soft(vec2(side/6.+seed*2.,way/130.+seed));
  float film=(.050+.15*exp(-max(way,0.)/38.))*(.25+1.75*smoothstep(.42,.80,fine*.58+broad*.42));
  // Ahead of the finger the fog is only pressed. If it goes on, this is wiped too.
  if(l>1e-4) film=mix(film,1.,smoothstep(.45*fine,1.,max(0.,(a-l)/r+.25)/1.2));
  // A fingertip that did not move has no way to leave streaks along.
  else film=.03+.10*soft(vP/7.)*soft(vP/2.3+9.);
  film=mix(film,1.,smoothstep(.93+.10*broad,1.2,s));
  o=vec4(4.,min(film,1.),4.,4.);
}`;

/** Drops. No two have the same outline, and one that moves is drawn out upwards. */
export const WATER_VERT = `#version 300 es
in vec4 aLine; in vec4 aKind; uniform vec2 uPane; out vec2 vP; flat out vec4 vDrop; flat out float vSeed;
void main(){
  vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)); float R=aLine.z*1.72+1.;
  vP=aLine.xy+vec2((c.x*2.-1.)*R,mix(-R*(1.+aLine.w),R,c.y));
  vDrop=aLine; vSeed=aKind.x; gl_Position=vec4(vP/uPane*2.-1.,0.,1.);
}`;
export const WATER_FRAG = `#version 300 es
precision highp float;
in vec2 vP; flat in vec4 vDrop; flat in float vSeed; out vec4 o;
void main(){
  vec2 d=(vP-vDrop.xy)/vDrop.z; float T=vDrop.w;
  if(d.y<0.){ float up=min(1.,-d.y/(1.+T)); d.x*=1.+(.05+.95*T)*up*up*up; d.y/=1.+T*.9; } else d.y*=.94;
  float a=atan(d.y,d.x),big=smoothstep(1.4,4.,vDrop.z);
  float e=length(d)*(1.+big*(.075*sin(2.*a+vSeed*40.)+.05*sin(3.*a+vSeed*91.)+.03*sin(5.*a+vSeed*17.)))*.673;
  if(e>=1.) discard;
  float k=1.-e*e; k*=k; o=vec4(k,k*vDrop.z/${WATER_SIZE}.,0.,0.);
}`;

/**
 * The old glass onto the new one. uMove takes a new place to an old one, 0 to 1.
 * uFresh: what is on the part that was not there before.
 */
export const COPY = `#version 300 es
precision highp float; uniform sampler2D uFrom; uniform vec4 uMove; uniform float uFresh; in vec2 v; out vec4 o;
void main(){
  vec2 q=v*uMove.xy+uMove.zw; float d=min(min(q.x,q.y),min(1.-q.x,1.-q.y));
  o=mix(vec4(uFresh,1.,0.,0.),texture(uFrom,q),step(0.,d));
}`;

/** What the visitor sees. */
export const VIEW = `#version 300 es
precision highp float;
uniform sampler2D uFog,uMarks,uWater,uNoise,uDroplets,uHub,uFacePicture,uMask,uVeiled,uLeather;
uniform vec2 uRes,uWaterTexel; uniform float uDpr;
uniform vec4 uPane; uniform float uRadius,uSeam;
uniform mat3 uUnit,uOpening; uniform vec3 uFace; uniform vec2 uHubSize; uniform float uFar,uWarm;
uniform vec3 uMine; uniform vec4 uSettled; uniform float uOn; uniform vec4 uPuffs[${MAX_PUFFS}];
out vec4 o;
const vec3 PAGE=vec3(.00972,.00972,.01096);
const vec2 CENTRE=vec2(${FACE_CENTRE.x}.,${FACE_CENTRE.y}.),CROP=vec2(${FACE.x}.,${FACE.y}.),CROP_SIZE=vec2(${FACE.w}.,${FACE.h}.);
${WIPED}
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float box(vec2 p,vec2 h,float r){ vec2 q=abs(p)-h+r; return min(max(q.x,q.y),0.)+length(max(q,0.))-r; }

// ---------- BEHIND THE GLASS ----------
// Where her breath is after a while. The cold shows it only a hand away from
// her lips, beside her face, and carries it off sideways and up.
vec2 path(float a,float side){ return vec2(side*(66.+58.*(1.-exp(-a*.5))+7.*a),12.-10.*a*a/(1.+.55*a)); }
float smoke(vec2 h){
  float all=0.;
  for(int i=0;i<${MAX_PUFFS};i++){
    vec4 P=uPuffs[i]; if(P.z<=0.) continue;
    float a=P.x,side=P.w<.68?1.:-1.;
    vec2 p=h-vec2(1303.,704.);
    vec4 n=texture(uNoise,(p+vec2(-side*24.*a,16.*a))/520.+P.w*3.),n2=texture(uNoise,(p+vec2(-side*12.*a,26.*a))/300.+P.w);
    p+=((n.rg-.5)*70.+(n2.gr-.5)*26.)*min(1.,.25+a*.35);
    float sum=0.,young=max(0.,a-P.y);
    for(int j=0;j<5;j++){
      float old=mix(young,a,float(j)*.25),r=9.+21.*sqrt(old)+5.*old;
      vec2 q=(p-path(old,side))/r; sum+=exp(-dot(q,q)*1.3)*6./(6.+old*4.);
    }
    // Thin places and thicker ones, not a cloud.
    float thread=n.r*.45+n2.g*.35+texture(uNoise,(p+vec2(0.,30.*a))/210.+.5).g*.20;
    all+=P.z*sum*.34*smoothstep(.1,1.,a)*(1.-smoothstep(2.8,6.3,a))*(.10+1.0*smoothstep(.22,.82,thread));
  }
  // Nothing of it is ever between her mouth and the glass.
  float face=smoothstep(.8,1.25,length((h-vec2(1303.,600.))/vec2(66.,128.)));
  return all*mix(.25,1.,face)*smoothstep(30.,66.,length((h-vec2(1303.,704.))*vec2(.85,1.)));
}

// What else is out there: a street at night, far out of focus, hardly any light.
vec3 street(vec2 h){
  vec2 s=h-CENTRE;
  float house=texture(uNoise,vec2(h.x/1900.+.13,.37)).r,gap=texture(uNoise,vec2(h.x/760.,.81)).r;
  float shape=smoothstep(.30,.85,house*.65+gap*.35);
  float sky=exp(-pow((s.y+60.)/230.,2.)),wet=smoothstep(20.,120.,s.y)*exp(-s.y/330.);
  float light=sky*(.25+1.25*shape)+wet*(.2+1.1*shape)*(.5+texture(uNoise,vec2(h.x/420.,h.y/2300.)).g);
  return vec3(.0040,.0050,.0056)*light*smoothstep(.75,1.7,length(s/vec2(84.,150.)));
}

// q in the window. She is behind everything, at her own size.
vec3 her(vec2 q,float veil){
  vec2 h=(q-uFace.xy)/uFace.z+CENTRE,uv=(h-CROP)/CROP_SIZE;
  float on=step(0.,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
  // Bent light must not pick a coarser copy of her.
  float lod=max(0.,-log2(uFace.z*uDpr));
  vec3 mask=textureLod(uMask,uv,lod).rgb;
  // The room around her goes into the dark first. Then only she is left.
  float seen=mix(mask.g,mask.b,smoothstep(.02,.45,uFar))*on;
  vec3 face=textureLod(uFacePicture,uv,lod).rgb;
  // The desk is reflected in the glass, as a line across her. Close to it, it is not.
  float off=h.y-${SEAM.y}-(h.x-${SEAM.x}.)*${SEAM.slope},line=smoothstep(6.5,4.5,abs(off-.5))*smoothstep(.1,.6,uFar);
  if(line>0.){
    vec2 up=vec2(0.,(off+5.5)/CROP_SIZE.y),down=vec2(0.,(6.5-off)/CROP_SIZE.y);
    face=mix(face,mix(textureLod(uFacePicture,uv-up,lod).rgb,textureLod(uFacePicture,uv+down,lod).rgb,clamp((off+5.5)/12.,0.,1.)),line);
  }
  vec3 c=face*seen,soft=textureLod(uVeiled,uv,0.).rgb*on/${VEILED}.;
  c=mix(c,soft,veil)*mix(1.,${HER_LIGHT.toFixed(2)},smoothstep(.1,.9,uFar));
  c+=street(h)*smoothstep(.2,.9,uFar);
  float s=smoke(h)*smoothstep(.0,.3,uFar);
  return mix(c,vec3(.150,.163,.170),min(.36,s*.62));
}

// ---------- ON THE GLASS ----------
// Height of the water that stands on it, in pixels.
float stands(vec2 uv){
  vec2 w=texture(uWater,uv).rg; float a=(w.r-${WATER_EDGE})/${(1 - WATER_EDGE).toFixed(2)};
  return a<=0.?0.:sqrt(min(a,1.))*.82*w.g/w.r*${WATER_SIZE}.;
}
// Height of what a finger pushed aside.
float film(vec4 m,float uneven){
  float k=(m.r-.375)/.055;
  return exp(-k*k)*uneven*1.5*smoothstep(.25,.9,m.g);
}

// The small tiles repeat. Two of them, turned, do not.
float wide(vec2 p){ return texture(uNoise,p/811.).r*.6+texture(uNoise,vec2(p.x*.8+p.y*.6,p.y*.8-p.x*.6)/523.+.21).g*.4; }

// Her breath, on her side: finer than the visitor's, and no finger reaches it.
float settled(vec2 p){
  if(uOn<=0.||uSettled.w<=0.) return 0.;
  vec4 n=texture(uNoise,p/290.+.17),n2=texture(uNoise,p/120.+.52);
  vec2 d=(p-uSettled.xy)/uSettled.z; d.y*=d.y>0.?.86:1.12;
  float e=length(d)/(.35+.65*uSettled.w)+(n.r-.5)*.34+(n.g-.5)*.16;
  float a=(1.-smoothstep(.28,1.,e))*smoothstep(0.,.5,uSettled.w);
  // It dries from its rim, and in patches.
  return clamp(a*(1.+.25*n2.r)-(1.-uOn)*(1.15+.35*n2.g),0.,1.);
}

// p in the window, q on the glass once it is close, sd to its edge.
vec3 pane(vec2 win,vec2 q,float sd){
  vec2 p=q-uPane.xy,uv=p/uPane.zw;
  vec4 f=texture(uFog,uv),m=texture(uMarks,uv);
  vec4 n=texture(uNoise,p/150.),n2=texture(uNoise,p/97.+.3),n3=texture(uNoise,p/143.+.6);
  // The light of the room behind the visitor, from above on the left.
  float room=1.10-.34*smoothstep(.0,1.25,uv.x*.45+uv.y*.75);

  // ---- where it is clear
  float fine=texture(uNoise,p/211.+.41).b-.5;
  float finger=wiped(m.r+(n3.b-.5)*.045-.15*(1.-smoothstep(.10,.80,m.g)))*smoothstep(.02,.68,m.g+fine*.30+(n.b-.5)*.12);
  // It dries from the sides a little, but mostly it closes: a thin end would be a thorn.
  float bank=.17*(1.-smoothstep(.05,.72,m.a)),wave=(n2.g-.5)*.05;
  float ran=smoothstep(.36,.48,m.b+wave-bank)*smoothstep(.02,.62,m.a);

  // ---- water
  vec2 e=max(uWaterTexel,vec2(.75)/uPane.zw),px=2.*e*uPane.zw;
  vec2 W=texture(uWater,uv).rg;
  float drop=smoothstep(${WATER_EDGE}-.05,${WATER_EDGE}+.07,W.r);
  vec2 grad=vec2(0.);
  if(W.r>.02) grad=vec2(stands(uv+vec2(e.x,0.))-stands(uv-vec2(e.x,0.)),stands(uv+vec2(0.,e.y))-stands(uv-vec2(0.,e.y)))/px;
  float uneven=.35+1.2*smoothstep(.3,.8,n3.g);
  vec2 lip=vec2(0.);
  if(m.r>.08){
    vec2 k=vec2(1.1)/uPane.zw;
    // The water that was pushed aside hangs on the lower edge only.
    vec2 in2=vec2(texture(uMarks,uv+vec2(k.x*2.,0.)).r-texture(uMarks,uv-vec2(k.x*2.,0.)).r,texture(uMarks,uv+vec2(0.,k.y*2.)).r-texture(uMarks,uv-vec2(0.,k.y*2.)).r);
    float foot=smoothstep(.25,.85,-in2.y/max(length(in2),1e-4));
    lip=foot*(1.-smoothstep(.3,.7,f.g))*vec2(film(texture(uMarks,uv+vec2(k.x,0.)),uneven)-film(texture(uMarks,uv-vec2(k.x,0.)),uneven),
             film(texture(uMarks,uv+vec2(0.,k.y)),uneven)-film(texture(uMarks,uv-vec2(0.,k.y)),uneven))/2.2*(1.-drop)*(1.-ran)*smoothstep(.10,.45,f.r);
  }
  grad+=lip;
  vec2 slope=-grad/sqrt(1.+dot(grad,grad));
  // Water that ran is a round thread: across it, from bank to bank, 1 to 0 to 1.
  float across=1.,rest=0.,run=ran*(1.-drop);
  if(run>0.){
    vec2 k=vec2(1.3)/uPane.zw;
    vec2 up=vec2(texture(uMarks,uv+vec2(k.x,0.)).b-texture(uMarks,uv-vec2(k.x,0.)).b,texture(uMarks,uv+vec2(0.,k.y)).b-texture(uMarks,uv-vec2(0.,k.y)).b);
    across=clamp((1.-m.b-wave)/(.61-bank),0.,1.);
    // The cone is as steep as the run is thin: so many pixels to the bank.
    rest=(1.-across)*1.53/max(length(up),.02);
    vec2 thread=-up/max(length(up),1e-4)*across*across*.93;
    // Its thickness is not the same all the way down.
    thread+=(vec2(n3.r,texture(uNoise,p/vec2(60.,38.)+.4).b)-.5)*vec2(.16,.18)*(1.-across*across);
    slope=mix(slope,thread,run);
  }
  float steep=length(slope);

  // ---- fog
  // The mist along the leather never leaves, and the rest is never quite dry.
  float haze=.035+.05*smoothstep(.25,.8,wide(p))+.17*(1.-smoothstep(-30.,60.,-sd+(wide(p*1.7)-.5)*90.))*(.25+.75*smoothstep(.35,1.,uv.y));
  float cl=max(max(finger*(1.-f.g),ran*(.955+.045*n.b)),drop);
  float fog=max(f.r,haze)*(1.-cl);
  vec4 dt=texture(uDroplets,p*uDpr/512.);
  // It comes and goes grain by grain: every droplet has its own moment.
  float there=dt.b*smoothstep(-.05,.12,fog*1.05-dt.a);
  float milk=smoothstep(.03,.88,fog+((n2.b-.5)*.09+fine*.16)*smoothstep(0.,.2,fog)*(1.-smoothstep(.6,.9,fog)));

  // ---- through it
  // A drop turns what is behind it over. A run only draws it together, so a
  // whole eye can be in one that is narrower than an eye.
  vec2 bend=-slope*mix(mix(7.,-uFace.z*15.,run),uFace.z*64.,drop);
  float hers=settled(p);
  vec3 c=her(win+bend,clamp(milk*1.4+haze*(1.-cl)*2.2*(1.-drop)+hers*1.5,0.,1.));
  c=mix(c,vec3(.150,.166,.172)*room*(1.+.10*(n.g-.5)+.10*(n2.a-.5))+c*.6,hers*.86);

  vec2 ds=dt.rg*2.-1.;
  float lit=dot(ds,vec2(.35,.93))*dt.b;
  // No lamp shines on it: it takes what light the room has, less near the frame.
  vec3 white=vec3(.186,.203,.208)*room*(.66+.62*wide(p*.6+50.))*(.62+.38*smoothstep(0.,130.,-sd));
  white*=1.+.10*(n.g-.5)+.07*(n2.a-.5)+.22*lit+.10*(there-.42)+.06*(n3.a-.5);
  // The film that a hand leaves is too thin for that curve. She stays sharp behind it.
  milk=max(milk,finger*f.g*f.r*(1.-ran)*(1.-drop));
  c=mix(c,white+c*.55,milk*.93);
  // Where it is thin one sees that it is made of drops.
  float thin=there*(1.-milk)*smoothstep(.0,.12,fog);
  c*=1.-.30*thin;
  c+=vec3(.17,.186,.19)*room*thin*(.10+.75*smoothstep(.1,.9,dot(ds,vec2(.35,.93))));

  // ---- light in the water
  // A drop turns the room upside down: dark above, the pale floor of it below.
  vec2 dir=slope/max(steep,1e-3);
  float below=smoothstep(.45,1.,dot(dir,vec2(.26,.96)))*smoothstep(.45,.85,steep);
  // Right at its edge a drop is dark again, or its foot would be lost in the fog.
  float edge=smoothstep(.88,.98,steep);
  float above=smoothstep(.0,1.,-dot(dir,vec2(.26,.96)));
  c*=1.-drop*(.30+.45*smoothstep(.55,.95,steep)*above);
  c+=vec3(.30,.325,.33)*room*below*drop*(.55+.6*n2.g)*(1.-.85*edge);
  c+=vec3(.020,.0225,.0235)*room*drop*(1.-.8*above)*(1.-edge);
  // The smallest ones are nearly all light, or they would be specks of dirt.
  c+=vec3(.052,.057,.058)*room*drop*(1.-smoothstep(.08,.22,W.g/max(W.r,1e-3)))*(.7+.6*below);
  // The rim of a line and of a run catches the same light, thinly.
  float rim=smoothstep(.10,.62,steep)*(1.-drop)*(1.-ran);
  c*=1.-.38*rim*(1.-max(0.,dot(dir,vec2(-.4,-.9))));
  c+=vec3(.150,.163,.168)*room*rim*smoothstep(.1,1.,dot(dir,vec2(.35,.93)))*.9;
  if(run>0.){
    // A run is clear. It gathers a little light in its middle, has one dark bank
    // where the room is, and on the other one a thin bright line that breaks off.
    float side=dot(dir,vec2(.93,.37)),along=texture(uNoise,p/vec2(190.,330.)+.7).g;
    c*=1.+run*1.05*(1.-hers)*(1.-across*across);
    c*=1.-run*.72*smoothstep(.35,.95,across)*smoothstep(.0,.8,-side);
    c+=vec3(.0085,.0100,.0106)*room*run*(1.-.75*across)*(.35+1.1*along);
    c+=vec3(.030,.034,.036)*room*run*smoothstep(.15,.75,across)*smoothstep(.0,.9,side);
    rest*=max(1.,uDpr*.75);
    float line=smoothstep(.1,1.,rest)*(1.-smoothstep(1.3,2.7,rest))*smoothstep(.45,.9,side);
    c+=vec3(.30,.325,.33)*room*run*line*(.12+1.1*smoothstep(.30,.75,along));
  }
  vec3 N=vec3(slope,sqrt(max(0.,1.-steep*steep)));
  float shine=max(dot(N,normalize(vec3(-.40,-.62,.68))),0.);
  c+=vec3(.52,.55,.56)*(pow(shine,70.)*drop+.35*pow(shine,30.)*rim);

  // ---- the glass itself: a little dust, its thickness
  c+=vec3(.0030,.0034,.0037)*room*(.4+.9*wide(p+900.))*(1.-milk);
  if(uMine.z>0.){ vec2 t=p-uMine.xy; float d=length(t*vec2(1.14,1.)); c*=1.-.30*uMine.z*milk*exp(-d*d/210.); c+=(1.-milk)*(vec3(.040,.038,.036)*uMine.z*smoothstep(12.,4.5,d)+vec3(.018)*uMine.z*exp(-d*d/600.)); }
  float dep=-sd;
  c*=mix(.18,1.,smoothstep(0.,15.,dep));
  c+=vec3(.040,.046,.050)*room*exp(-pow((dep-2.6)/1.1,2.));
  return c;
}

vec3 leather(vec2 q,float sd){
  vec2 h=uPane.zw*.5,p=q-uPane.xy-h;
  vec2 out2=vec2(box(p+vec2(.5,0.),h,uRadius)-box(p-vec2(.5,0.),h,uRadius),box(p+vec2(0.,.5),h,uRadius)-box(p-vec2(0.,.5),h,uRadius));
  out2/=max(length(out2),1e-3);
  const float K=1./236.;
  vec2 uv=q*K; float d=1.2*K;
  vec4 t=texture(uLeather,uv);
  // Wear is larger than the tile.
  t.g=mix(t.g,wide(q*.9+300.),.72);
  vec2 rough=vec2(texture(uLeather,uv+vec2(d,0.)).r-texture(uLeather,uv-vec2(d,0.)).r,texture(uLeather,uv+vec2(0.,d)).r-texture(uLeather,uv-vec2(0.,d)).r);
  vec3 N=vec3(-rough*1.5,1.);

  // It folds over the edge of the glass, and is pulled in along the seam.
  float lip=clamp(1.-sd/13.,0.,1.); N.xy-=out2*lip*lip*2.4;
  float a=sd-uSeam,pull=exp(-a*a/30.);
  N.xy+=out2*sign(a)*-.0+out2*(a/5.5)*pull*-1.15;

  // Stitches, counted so that they meet at the corners.
  float period=8.4; vec2 flatPart=h-uRadius,c2=abs(p)-flatPart; float phase;
  if(c2.x>0.&&c2.y>0.){
    float x=flatPart.x/period,y=-flatPart.y/period,turn=atan(c2.x,c2.y)/1.5708;
    float k=y-x; k+=floor((uRadius+uSeam)*1.5708/period-k+.5); phase=x+k*turn;
  } else phase=c2.y>c2.x?abs(p.x)/period:-abs(p.y)/period;
  float along=(fract(phase)-.5)*period+a*.45;
  float thread=smoothstep(1.5,.7,length(vec2(max(abs(along)-2.1,0.),a)));
  float hole=exp(-(pow((abs(along)-period*.5),2.)+a*a)/2.2);
  N.xy+=vec2(-out2.y,out2.x)*along*.10*pull;
  N=normalize(mix(N,vec3(out2*a*.5,1.),thread*.8));

  // A little comes back from the glass. Most is far away, above on the left.
  float reach=.34;
  vec3 L1=normalize(vec3(-out2,.42)),L2=normalize(vec3(-.45,-.72,.55)),V=vec3(0.,0.,1.);
  float near=reach*exp(-sd/52.);
  vec3 albedo=mix(vec3(.0190,.0186,.0192),vec3(.040,.039,.040),smoothstep(.35,.85,t.g));
  albedo=mix(albedo,vec3(.105,.098,.092)*(1.+1.2*uWarm),thread);
  vec2 w=(q-uRes/uDpr*.5)/(uRes/uDpr);
  float room=(.62+.38*smoothstep(.55,-.45,w.y+w.x*.35))*(1.+1.5*uWarm);
  vec3 c=albedo*(vec3(.95,1.10,1.20)*max(dot(N,L1),0.)*near*1.7+vec3(1.,1.02,1.06)*max(dot(N,L2),0.)*room*.95+.10);
  float worn=.5+t.g;
  c+=vec3(.86,1.,1.08)*pow(max(dot(N,normalize(L1+V)),0.),14.)*near*.085*worn;
  c+=vec3(.98,1.,1.04)*pow(max(dot(N,normalize(L2+V)),0.),11.)*room*.026*worn;
  c*=1.-.6*hole*(1.-thread);
  c*=1.-.32*pull*(1.-thread);
  c*=smoothstep(-.5,2.5,sd);
  return c;
}

void main(){
  vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
  vec3 c=vec3(0.);
  // One frame: the opening in the desk is the glass, on its way.
  vec3 u=uUnit*vec3(p,1.); u/=u.z;
  vec2 q=uPane.xy+u.xy*uPane.zw;
  float sd=box(q-uPane.xy-uPane.zw*.5,uPane.zw*.5,uRadius);
  float close=sd<0.?smoothstep(.30,.75,uFar):smoothstep(.50,.96,uFar);
  if(close>0.) c=sd<0.?pane(p,q,sd):leather(q,sd);
  if(uFar<1.){
    vec3 g=uOpening*vec3(u.xy,1.);
    vec2 h=g.xy/g.z,k=h/uHubSize,e=min(k,1.-k);
    vec2 gx=dFdx(k),gy=dFdy(k);
    vec3 hub=mix(PAGE,textureGrad(uHub,clamp(k,0.,1.),gx,gy).rgb,step(0.,min(e.x,e.y)));
    // The picture is a sheet with a hole in it, and she is further away.
    vec2 uv=(h-CROP)/CROP_SIZE;
    float hole=(1.-texture(uMask,uv).r)*step(0.,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
    // The mist is in the picture. She is only where it has been opened.
    vec4 m=texture(uMarks,u.xy); float shut=smoothstep(.05,.7,texture(uFog,u.xy).r)*(1.-max(wiped(m.r)*smoothstep(.02,.68,m.g),smoothstep(.36,.48,m.b)*m.a));
    hub=mix(hub,her(p,0.),hole*(1.-shut));
    c=mix(hub,c,close);
  }
  o=vec4(enc(c)+(hash(gl_FragCoord.xy)-.5)/255.*step(.001,uFar),1.);
}`;
