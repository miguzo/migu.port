import { cover, Film, HEAD, Program } from "../film";

/**
 * The house and its field, seen from five places, and the film it is seen through.
 *
 * Each place is a few pictures added in linear light: what is lit by the day
 * and by the small room, then what the bulb behind the visitor lights. Nine
 * renders of the visitor's own shadow are kept as ratios of the bulb's light,
 * so the shadow falls over every shape by itself. One of them is shown: whoever
 * only looks around does not move, and neither does the shadow.
 *
 * `kneel` keeps the units of the hub: 1 is the width of the hub picture, and
 * the camera is the hub's own, only wider. The others are frames of their own:
 * at the window, behind the house, facing it, and close to its glass. There
 * the visitor is not a shadow but a reflection, and the same nine ratios do it.
 */
export const KNEEL = { w: 3.8, h: 2.4, up: 1.45 };
export const WINDOW = { w: 2400, h: 1500 };
export const HUB_RATIO = 1619 / 2127;
/** The visitor in the middle, of nine. */
const UPRIGHT = 4;

export type View = "kneel" | "window" | "field" | "yard" | "pane";
/** Under the sky: it snows everywhere, not only behind the panes. */
const OPEN: Record<View, number> = { kneel: 0, window: 0, field: 1, yard: 1, pane: 0 };
export type Slot = "night" | "lamp" | "body" | "mask";

export type Look = {
  view: View;
  /** kneel: centre of the hub picture. window: left and top of the frame. CSS pixels. */
  x: number;
  y: number;
  /** kneel: width of the hub picture. window: width of the frame. */
  size: number;
  /** 0: only the hub picture on the page colour. 1: the whole room, on film. */
  reveal: number;
  /** 0 to 1, the light of the thing under the hand. */
  warm: number;
  /** 0 to 1, a little more day in the panes. */
  day: number;
  /** 0 to 1, the light of the place one is about to go to. */
  far: number;
  /** The lamps across the field are out. */
  out: boolean;
  /** The small window beside the door of the house is lit: its room is open. */
  lit: boolean;
  /** 0 is black. */
  light: number;
  time: number;
};

/** The pictures, added. Written into an sRGB target, so the values stay linear. */
const SCENE = `${HEAD}
uniform sampler2D uHub,uNight,uLamp,uBody,uMask;
uniform vec2 uRes; uniform vec3 uView;
uniform float uDpr,uKneel,uReveal,uStep,uWarm,uDay,uTime,uOpen,uFar,uOut,uLit; uniform vec2 uHead;
const vec3 PAGE=vec3(0.00972,0.00972,0.01096);
float body(vec2 uv,float i){
  vec2 c=vec2(mod(i,3.),floor(i/3.)),q=clamp(uv,vec2(.003),vec2(.997));
  float r=texture(uBody,(c+q)/3.).r; return r*r;
}
float soft(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+1.),f.x),f.y); }
float mist(vec2 p){ return soft(p)*.55+soft(p*2.1+3.7)*.3+soft(p*4.3+9.1)*.15; }
// Snow at night is only there where a light is. Every flake falls at its own pace,
// sways on its own, and catches the light when it turns. The wind comes and goes.
float fall(vec2 p,float n,float speed,float r,float rare,float wind){
  p.x+=wind*p.y; p*=vec2(n,n*.5); float col=h(vec2(floor(p.x),n)); p.y-=uTime*speed*n*.5*(.75+.5*col)+col*17.;
  vec2 i=floor(p); if(h(i+n)>rare) return 0.;
  float a=h(i+3.1),b=h(i+7.7),t=uTime*(.7+.9*b)+a*6.28;
  vec2 f=fract(p)-.5-vec2((a-.5)*.4+.17*sin(t),(b-.5)*.4+.05*sin(t*1.7)); f.y*=2.; f.x+=(wind+.10*cos(t))*f.y;
  f.y=max(abs(f.y)-.045-.05*a,0.); float s=r*(.45+.75*h(i+11.3)*h(i+11.3));
  return exp(-dot(f,f)/(s*s))*(.30+.70*b)*(.62+.38*sin(t*2.3+b*9.));
}
// Those right before the eye are only soft round spots.
float near(vec2 p,float n,float speed,float wind){
  p.x+=wind*p.y; p*=n; p.y-=uTime*speed*n; vec2 i=floor(p); if(h(i+n)>.20) return 0.;
  float a=h(i+3.1),b=h(i+7.7); vec2 f=fract(p)-.5-vec2((a-.5)*.4+.10*sin(uTime*.6+a*6.28),(b-.5)*.4); float s=.09+.12*a;
  return smoothstep(s,s*.45,length(f))*(.4+.6*b);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr,uv,snow;
  float inside=0.; vec3 hub=vec3(0.); vec2 p=vec2(0.);
  if(uKneel>.5){
    p=(px-uView.xy)/uView.z;
    uv=vec2(.5+p.x/${KNEEL.w.toFixed(2)},(p.y+${KNEEL.up.toFixed(2)})/${KNEEL.h.toFixed(2)});
    vec2 hv=vec2(p.x+.5,p.y/${HUB_RATIO.toFixed(6)}+.5);
    vec2 e=min(hv,1.-hv)*vec2(1.,${HUB_RATIO.toFixed(6)});
    float one=1./(uView.z*uDpr);
    inside=smoothstep(-one*.5,max(one*.5,.014*uReveal),min(e.x,e.y));
    hub=texture(uHub,clamp(hv,0.,1.)).rgb; snow=p*1.7;
  } else { uv=(px-uView.xy)/vec2(uView.z,uView.z*${(WINDOW.h / WINDOW.w).toFixed(5)}); snow=uv*vec2(1.6,1.); }
  // Outside is a collage: blue is how near a thing is, and near things slide a little more.
  if(uOpen>.5){ vec2 q=uv; uv=q-uHead*texture(uMask,q).b; uv=q-uHead*texture(uMask,uv).b; }
  vec3 mask=texture(uMask,uv).rgb; float air=max(mask.r,uOpen);
  vec3 night=texture(uNight,uv).rgb;
  // The small window of the yard, for who has been through the maze: pale, with a cloth before it. The same as in the walk.
  if(uLit>.5){
    vec2 k=(uv-vec2(.7104,.5920))/vec2(.0455,.1290);
    if(all(greaterThan(k,vec2(0.)))&&all(lessThan(k,vec2(1.)))){
      float x=uv.x*1583.,cloth=.82+.18*sin(x*1.9+.4*sin(uv.y*49.))*smoothstep(.62,.9,k.x)+.10*(soft(uv*vec2(253.,159.))-.5);
      night=mix(night,vec3(.215,.250,.262)*cloth*(1.-.30*k.y)*(1.-.45*smoothstep(.62,.68,k.x)),smoothstep(.016,.004,dot(night,vec3(.33))));
    }
  }
  night*=1.+.22*uDay*mask.r;
  // Kneeling, what is lit up under the hand far away is the door, and the light of the entrance.
  if(uKneel>.5) night*=1.+.40*uFar*(1.-smoothstep(.27,.36,uv.x));
  float r=body(uv,uStep);
  // The small room has a light of its own, and the bulb over it. The visitor's
  // shadow falls into it too: green is the lamp on that picture, blue the rest.
  hub*=mix(vec3(1.),vec3(1.12,1.,.80)*(3.*mask.b*mix(.62,1.,r)+2.*mask.g*r),uReveal);
  // Somebody that near also stands between the box and the rest of the room.
  if(uKneel>.5) night*=mix(mix(.50,1.,r),1.,mask.r);
  vec3 c=mix(night,hub,inside);
  // Across the field only the small lamp over the door goes on when the others are out.
  c+=texture(uLamp,uv).rgb*r*(1.-inside)*uReveal*(1.+.45*uFar*(1.-uKneel))*mix(1.,mask.g,uOut);
  if(air>.01&&uReveal>.01){
    vec2 q=uOpen>.5?uv*vec2(1.6,1.):snow; float wind=.12+.07*sin(uTime*.11)+.03*sin(uTime*.27);
    // The light that hangs in the air there: the lamps and panes, seen very much out of focus.
    vec3 lit=(textureLod(uLamp,uv,5.).rgb*.6+textureLod(uLamp,uv,6.5).rgb*.9)*mix(1.,mask.g,uOut*uOpen);
    float grain=fall(q,140.,.030,.17,.46,wind)*.60+fall(q+1.7,84.,.046,.165,.38,wind)*.95+fall(q+5.3,46.,.074,.135,.20,wind*1.15)*1.15;
    grain+=near(q+2.9,7.,.13,wind*1.3)*.13+near(q+8.3,12.,.105,wind*1.2)*.17;
    float day=fall(q+8.1,110.,.040,.12,.26,wind)*.020;
    // A gust takes the dry snow along the ground, in thin sheets.
    if(uOpen>.5){
      float gust=smoothstep(.35,.95,soft(vec2(uTime*.13,3.))),low=smoothstep(.76,.86,uv.y)*(1.-.7*mask.b);
      float sheet=soft(vec2(q.x*2.6-uTime*.42+q.y*3.,q.y*30.+1.4*soft(vec2(q.x*3.-uTime*.3,7.))))*soft(vec2(q.x*7.-uTime*.75,q.y*64.));
      grain+=smoothstep(.18,.62,sheet)*gust*low*.30; day+=smoothstep(.18,.62,sheet)*gust*low*.020;
    }
    // What drifts between the trees, and over the ground.
    float veil=mist(q*vec2(2.2,5.)+vec2(uTime*.018,uTime*.003))-.46;
    vec3 out_=lit*grain*2.+vec3(.46,.48,.49)*day+night*veil*.34*(uOpen>.5?smoothstep(.05,.45,uv.y)*(1.-.55*mask.b):.6);
    c+=out_*air*(1.-inside)*uReveal;
  }
  c*=1.+.14*uWarm*inside;
  if(uKneel>.5){
    float away=length(max(vec2(abs(p.x)-.5,abs(p.y)-.3806),0.));
    c=mix(c,mix(PAGE,c,smoothstep(0.,1.,uReveal*4.4-away*2.2)),1.-inside);
  }
  o=vec4(c,1.);
}`;

const UNITS = { hub: 0, night: 1, lamp: 2, body: 3, mask: 4} as const;

export class RoomRenderer {
  private gl: WebGL2RenderingContext;
  private scene: Program;
  private film: Film;
  private textures = new Map<string, WebGLTexture>();
  private blank: WebGLTexture;
  private white: WebGLTexture;

  /** Throws when WebGL 2 is not there. */
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.scene = new Program(gl, SCENE);
    this.film = new Film(gl);
    cover(gl);
    const plain = (v: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255]));
      return t;
    };
    this.blank = plain(0);
    this.white = plain(255);
    gl.useProgram(this.scene.it);
    for (const [name, unit] of [["uHub", UNITS.hub], ["uNight", UNITS.night], ["uLamp", UNITS.lamp], ["uBody", UNITS.body], ["uMask", UNITS.mask]] as const)
      gl.uniform1i(this.scene.u(name), unit);
  }

  put(key: "hub" | `${View} ${Slot}`, image: TexImageSource) {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, t);
    // Shadows and masks are amounts, not colours.
    const amount = key.endsWith("body") || key.endsWith("mask");
    gl.texImage2D(gl.TEXTURE_2D, 0, amount ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    if (!amount) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, amount ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(key, t);
  }

  draw(look: Look, width: number, height: number, dpr: number) {
    const { gl, scene, film } = this;
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    film.open(w, h);
    gl.useProgram(scene.it);
    const bind = (unit: number, key: string, none = this.blank) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures.get(key) ?? none);
    };
    bind(UNITS.hub, "hub");
    for (const slot of ["night", "lamp", "body", "mask"] as const) bind(UNITS[slot], `${look.view} ${slot}`, slot === "body" ? this.white : this.blank);
    gl.uniform2f(scene.u("uRes"), w, h);
    gl.uniform1f(scene.u("uDpr"), dpr);
    gl.uniform3f(scene.u("uView"), look.x, look.y, look.size);
    gl.uniform1f(scene.u("uKneel"), look.view === "kneel" ? 1 : 0);
    gl.uniform1f(scene.u("uReveal"), look.reveal);
    gl.uniform1f(scene.u("uStep"), UPRIGHT);
    gl.uniform1f(scene.u("uWarm"), look.warm);
    gl.uniform1f(scene.u("uDay"), look.day);
    gl.uniform1f(scene.u("uTime"), look.time);
    gl.uniform1f(scene.u("uOpen"), OPEN[look.view]);
    gl.uniform1f(scene.u("uFar"), look.far);
    // How far the head is turned, read from where the frame stands in the window.
    const tall = (look.size * WINDOW.h) / WINDOW.w;
    const turned = (at: number, size: number, room: number) => (size - room < 1 ? 0 : (at - (room - size) / 2) / ((size - room) / 2));
    gl.uniform2f(scene.u("uHead"), 0.0065 * turned(look.x, look.size, width), 0.004 * turned(look.y, tall, height));
    gl.uniform1f(scene.u("uOut"), look.out ? 1 : 0);
    gl.uniform1f(scene.u("uLit"), look.lit ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // In the room there is only the lamp and the moon: around the box it has to stay dark.
    film.develop({ amount: look.reveal, light: look.light, time: look.time, dpr, halo: look.view === "kneel" ? [0.45, 0.16] : undefined });
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.scene.it);
    this.film.dispose();
  }
}
