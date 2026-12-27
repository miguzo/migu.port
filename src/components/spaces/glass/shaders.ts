import { FACE, FACE_CENTRE } from "./standins";
import { FOG_S, MAX_DROPS } from "./surface";

/*
 * Two textures hold the state of the glass.
 * fog:   r the visitor's fog, g hers, b beads of water (height), a unused
 * marks: r what the visitor wiped, g its ghost, b what she wiped, a its ghost
 * A wiped mark is stored as a soft cone (1 on the line, 0.41 at the edge of the
 * finger), so its edge stays sharp at any screen size.
 */

export const FULL = `#version 300 es
in vec2 a; out vec2 v; void main(){ v=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;

const WIPED = `
float wiped(float m){ return smoothstep(.35,.49,m); }
float wipedByHer(float m){ return smoothstep(.22,.56,m); }`;

/** Breath, drying, ghosts. */
export const STEP = `#version 300 es
precision highp float;
uniform sampler2D uFog,uMarks,uNoise;
uniform vec2 uPane; uniform float uDry,uDt,uFirst;
uniform vec4 uBlow[2]; uniform vec2 uRate,uGentle; uniform vec4 uWarmAt; uniform float uWarmRate;
in vec2 v; layout(location=0) out vec4 oFog; layout(location=1) out vec4 oMarks;
${WIPED}
// Distance to the mouth, made uneven. 1 is the rim of the breath.
float reach(vec2 p,vec4 b,vec4 n){ return length((p-b.xy)/max(b.zw,vec2(1.)))+(n.r-.5)*.28+(n.g-.5)*.17+(n.b-.5)*.10; }
void main(){
  vec2 p=v*uPane; vec4 f=texture(uFog,v),m=texture(uMarks,v);
  vec4 n=texture(uNoise,p/310.),n2=texture(uNoise,p.yx/470.+.37);
  n=mix(n,n2,vec4(.35,.35,0.,0.));
  if(uFirst>.5){
    vec2 e=min(p,uPane-p); float d=min(e.x,e.y)-22.*exp(-abs(e.x-e.y)/60.);
    float a=smoothstep(92.,-14.,d+(n.r-.5)*84.+(n.g-.5)*26.)*.74;
    oFog=vec4(a,0.,0.,0.); oMarks=vec4(0.); return;
  }
  vec2 dep=vec2(0.);
  for(int i=0;i<2;i++){
    if(uRate[i]<=0.) continue;
    float e=reach(p,uBlow[i],i==0?n:n.grba);
    float cap=(1.-smoothstep(.18,1.12,e))*(.88+.2*n.b);
    dep[i]=max(0.,min(f[i]+uRate[i]*uDt,cap)-f[i]);
  }
  dep*=1.-uGentle*vec2(wiped(m.r),wipedByHer(m.b));
  f.rg+=dep;
  // Fog coming back over a mark closes it, and leaves its ghost.
  m.ga=max(m.ga,vec2(wiped(m.r),wipedByHer(m.b)));
  m.r=max(0.,m.r-dep.r*1.35); m.b=max(0.,m.b-dep.g*1.35);
  if(uWarmRate>0.){
    float w=uWarmRate*uDt*(1.-smoothstep(.72,1.,reach(p,uWarmAt,n)));
    f.r=max(0.,f.r-w); m.r=max(0.,m.r-w); m.g=max(0.,m.g-w); f.b=max(0.,f.b-w);
  }
  if(uDry>0.){
    vec2 around=vec2(0.);
    for(int i=0;i<8;i++){ float t=float(i)*.7854; around+=texture(uFog,v+vec2(cos(t),sin(t))*17./uPane).rg; }
    around/=8.;
    // The middle lasts, the edges go.
    vec2 k=(.72+.85*(1.-clamp(around*1.15,0.,1.)))/vec2(${FOG_S.toFixed(1)},${(FOG_S * 1.25).toFixed(1)});
    f.rg=max(vec2(0.),f.rg-k*uDry);
    f.r*=1.-wiped(m.r)*min(1.,uDry*4.); f.g*=1.-wipedByHer(m.b)*min(1.,uDry*3.);
    f.b=max(0.,f.b-uDry*.016);
    vec2 bare=1.-smoothstep(vec2(.04),vec2(.22),around);
    m.rb=max(vec2(0.),m.rb-uDry*(vec2(.006)+bare*.14));
    m.ga=max(vec2(0.),m.ga-uDry*vec2(.0068,.012));
  }
  oFog=f; oMarks=m;
}`;

/** Fingers, beads and trails, many at once. */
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
  if(vKind.z>1.5){ float q=1.-(s*s)/(r*r); o=vec4(0.,0.,q>0.?sqrt(q)*min(1.,r/5.):0.,0.); return; }
  float m=max(0.,1.-s/(1.7*r));
  o=vKind.z<.5?vec4(m,0.,0.,0.):vec4(0.,0.,m,0.);
}`;

/** The old glass onto the new one. uMove takes a new place to an old one, 0 to 1. */
export const COPY = `#version 300 es
precision highp float; uniform sampler2D uFrom; uniform vec4 uMove; in vec2 v; out vec4 o;
void main(){ vec2 q=v*uMove.xy+uMove.zw; o=texture(uFrom,q)*step(0.,min(min(q.x,q.y),min(1.-q.x,1.-q.y))); }`;

/** What the visitor sees. */
export const VIEW = `#version 300 es
precision highp float;
uniform sampler2D uFog,uMarks,uNoise,uDroplets,uHub,uOpen,uShut,uVeiled,uLeather;
uniform vec2 uRes,uTexel; uniform float uDpr;
uniform vec4 uPane; uniform float uRadius,uSeam;
uniform vec3 uHubAt,uAt; uniform vec2 uHubSize; uniform float uClose;
uniform vec3 uFace; uniform vec2 uShift,uLean; uniform float uChest,uLids,uWarm;
uniform vec3 uTip,uMine; uniform vec4 uDrops[${MAX_DROPS}]; uniform int uDropCount;
out vec4 o;
const vec3 PAGE=vec3(.00972,.00972,.01096);
${WIPED}
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }

float box(vec2 p,vec2 h,float r){ vec2 q=abs(p)-h+r; return min(max(q.x,q.y),0.)+length(max(q,0.))-r; }

// How much of her light reaches a point.
float glow(vec2 q){ vec2 d=(q-uFace.xy)/(uFace.z*vec2(150.,185.)); return exp(-dot(d,d)*.42)*.86+.14; }

vec3 her(vec2 q,float veil){
  float s=uFace.z*(1.+.007*uChest);
  vec2 uv=((q-uFace.xy-uLean)/s+vec2(${FACE_CENTRE.x - FACE.x}.,${FACE_CENTRE.y - FACE.y}.))/vec2(${FACE.w}.,${FACE.h}.);
  vec3 far=texture(uVeiled,uv).rgb;
  if(veil>.985) return far*.62;
  vec3 c=texture(uOpen,uv).rgb;
  // The lid comes down over the eye, it does not fade in.
  if(uLids>0.){ float line=${((577 - FACE.y) / FACE.h).toFixed(4)}+${(38 / FACE.h).toFixed(4)}*uLids; c=mix(c,texture(uShut,uv).rgb,smoothstep(line+.016,line-.016,uv.y)*step(.001,uLids)); }
  return mix(c*.60,far*.62,veil);
}

// Height of the water on the visitor's side, in pixels.
float water(vec2 uv,float uneven){
  float m=texture(uMarks,uv).r,b=texture(uFog,uv).b;
  float k=(m-.29)/.10;
  return exp(-k*k)*uneven*2.1+b*5.*(1.-wiped(m));
}

// A lens in front of a light: it shines on the side away from it.
float lens(vec2 slope,vec2 q){
  vec2 t=normalize(uFace.xy-q+vec2(.01,-uFace.z*30.));
  return smoothstep(.15,.95,-dot(slope,t));
}

// The small tiles repeat. Two of them, turned, do not.
float wide(vec2 p){ return texture(uNoise,p/811.).r*.6+texture(uNoise,vec2(p.x*.8+p.y*.6,p.y*.8-p.x*.6)/523.+.21).g*.4; }

vec3 pane(vec2 q,float sd){
  vec2 p=q-uPane.xy,uv=p/uPane.zw;
  vec4 f=texture(uFog,uv),m=texture(uMarks,uv);
  vec4 n=texture(uNoise,p/150.),n2=texture(uNoise,p/61.+.3);
  float g=glow(q);

  // ---- water
  float wet=.22+.78*smoothstep(.0,.35,f.r+.6*f.b);
  float uneven=wet*(.30+1.25*smoothstep(.25,.85,n2.g));
  vec2 e=max(uTexel,vec2(1.)/uPane.zw)*.9,px=e*uPane.zw;
  vec2 grad=vec2(water(uv+vec2(e.x,0.),uneven)-water(uv-vec2(e.x,0.),uneven),water(uv+vec2(0.,e.y),uneven)-water(uv-vec2(0.,e.y),uneven))/(2.*px);
  vec2 slope=-grad/sqrt(1.+dot(grad,grad));
  float drop=0.;
  for(int i=0;i<uDropCount;i++){
    vec4 D=uDrops[i]; vec2 r=p-D.xy; if(r.y<0.) r.y/=1.+D.w; r.x*=1.+.35*smoothstep(0.,-D.z*(1.+D.w),p.y-D.y);
    float d=length(r)/D.z; if(d<1.05){ float in1=smoothstep(1.05,.9,d); slope=mix(slope,r/D.z,in1); drop=max(drop,in1); }
  }

  // ---- her side: softer, further, never as clear as ours
  vec2 bend=-slope*(9.+16.*drop);
  float cl=max(wiped(m.r+(n2.b-.5)*.05),drop);
  // The room is cold: this glass is never quite dry, except where it was wiped.
  // The mist along the leather never leaves.
  float haze=.055+.10*smoothstep(.2,.8,wide(p))+.42*smoothstep(54.,-10.,-sd+(wide(p*2.3)-.5)*88.);
  float fog=max(f.r,haze)*(1.-cl)*(1.-.42*m.g);
  float milk=smoothstep(.03,.80,fog+(n2.b-.5)*.10*smoothstep(0.,.2,fog));
  vec2 hu=(p+bend+uShift)/uPane.zw,s=(1.6+3.*milk)/uPane.zw;
  float hf=0.,hm=0.,hg=0.;
  for(int i=0;i<4;i++){
    vec2 k=vec2(i<2?-1.:1.,(i&1)==0?-1.:1.)*s; vec4 a=texture(uMarks,hu+k); hf+=texture(uFog,hu+k).g; hm+=a.b; hg+=a.a;
  }
  hf*=.25; float raw=hm*.25; hm=wipedByHer(raw); hg*=.25;
  float soft=smoothstep(.0,1.05,hf*(1.-.24*hg)),hers=soft*(1.-.94*hm);
  float brim=soft*exp(-pow((raw-.30)/.085,2.));
  vec3 c=her(q+bend*2.2+uShift*1.7,clamp(.16+hers*.84+milk*.9,0.,1.));
  // Her drops are on the far side of the pane: seen, but never sharp.
  float grain=(texture(uDroplets,hu*uPane.zw/300.,1.6).b-.42)*.55+(n.g-.5)*.30+(n2.r-.5)*.22;
  // Wet glass is darker than fog, also where her face is behind it.
  c*=1.-.50*hm*smoothstep(.05,.5,hf+.35*hm);
  vec3 herFog=(vec3(.018,.0235,.028)+vec3(.088,.106,.121)*g)*(1.+grain);
  c=mix(c,herFog+c*.30,hers*.86);
  c+=vec3(.040,.047,.053)*brim*(.3+.7*g);
  if(uTip.z>0.){
    vec2 t=p+bend+uShift-uTip.xy; float a=exp(-dot(t,t)/150.),b=exp(-dot(t-vec2(0.,17.),t-vec2(0.,17.))/620.);
    c+=(vec3(.085,.088,.092)*a+vec3(.026,.030,.034)*b)*uTip.z*(.45+.55*g);
  }

  // ---- our side
  if(m.r>.33){
    // A line is dark only as long as there is fog around it.
    vec2 k=15./uPane.zw;
    float ar=.25*(texture(uFog,uv+vec2(k.x,0.)).r+texture(uFog,uv-vec2(k.x,0.)).r+texture(uFog,uv+vec2(0.,k.y)).r+texture(uFog,uv-vec2(0.,k.y)).r);
    c*=1.-.38*wiped(m.r)*(1.-drop)*smoothstep(.08,.42,ar);
  }
  vec4 dt=texture(uDroplets,p*uDpr/512.);
  vec2 ds=dt.rg*2.-1.;
  float there=dt.b*smoothstep(-.06,.10,fog*1.05-dt.a)*(1.-cl);
  vec3 mineFog=vec3(.030,.033,.036)+vec3(.128,.143,.153)*g;
  mineFog*=.90+.22*(n.g-.5)+.16*(n2.a-.5)+.20*(there-.35);
  c=mix(c,mineFog+c*.30,milk*.90);
  float thin=there*(1.-.72*milk);
  c*=1.-.35*thin;
  c+=vec3(.20,.225,.24)*g*lens(ds,q)*thin;

  // ---- light in the water
  float steep=dot(slope,slope);
  c*=1.-.55*smoothstep(.05,.7,steep)*(1.-lens(slope,q));
  c+=vec3(.36,.41,.44)*(.25+g)*lens(slope,q)*(.55+.45*drop)*smoothstep(.02,.4,steep);
  vec3 N=vec3(slope,sqrt(max(0.,1.-steep)));
  c+=vec3(.42,.45,.48)*pow(max(dot(N,normalize(vec3(-.42,-.62,.66))),0.),46.)*step(.02,steep)*(.4+.6*g);

  // ---- the glass itself: a little dust, a slow reflection, its thickness
  float slant=(p.x*.8+p.y*.55)/uPane.w;
  c+=vec3(.0042,.0048,.0056)*(smoothstep(.0,.35,slant)*smoothstep(.72,.42,slant)+.35)*(.55+.9*wide(p+900.));
  c+=vec3(.010,.011,.012)*g*smoothstep(.93,1.,n2.a)*(1.-milk);
  if(uMine.z>0.){ vec2 t=p-uMine.xy; float d=length(t*vec2(1.14,1.)); c+=vec3(.052,.049,.046)*uMine.z*smoothstep(12.,4.5,d)+vec3(.026)*uMine.z*exp(-d*d/700.); }
  float dep=-sd;
  c*=mix(.18,1.,smoothstep(0.,15.,dep));
  c+=vec3(.085,.105,.120)*g*exp(-pow((dep-2.6)/1.1,2.));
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

  // Her light, from the opening. A cold one, far away, above on the left.
  float reach=glow(q-out2*(sd+30.));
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
  if(uClose>0.){
    vec2 q=uFace.xy+(p-uAt.xy)/uAt.z;
    float sd=box(q-uPane.xy-uPane.zw*.5,uPane.zw*.5,uRadius);
    c=sd<0.?pane(q,sd):leather(q,sd);
  }
  if(uClose<1.){
    vec2 h=(p-uHubAt.xy)/uHubAt.z/uHubSize,e=min(h,1.-h);
    vec2 gx=dFdx(h),gy=dFdy(h);
    vec3 hub=mix(PAGE,textureGrad(uHub,clamp(h,0.,1.),gx,gy).rgb,step(0.,min(e.x,e.y)));
    // It begins at her face and goes outwards: the frame is the last to change.
    vec2 r=((p-uAt.xy)/uAt.z)/(uPane.zw*.5);
    c=mix(hub,c,smoothstep(0.,1.,uClose*2.1-1.1*min(1.,length(r)*.72)));
  }
  o=vec4(enc(c)+(hash(gl_FragCoord.xy)-.5)/255.*step(.001,uClose),1.);
}`;
