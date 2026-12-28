import { cover, Film, HEAD, Program } from "../film";

/**
 * The house and its field, seen from five places, and the film it is seen through.
 *
 * Each place is a few pictures added in linear light: what is lit by the day
 * and by the small room, then what the bulb behind the visitor lights. Nine
 * renders of the visitor's own shadow are kept as ratios of the bulb's light,
 * so the shadow falls over every shape by itself.
 *
 * `kneel` keeps the units of the hub: 1 is the width of the hub picture, and
 * the camera is the hub's own, only wider. The others are frames of their own:
 * at the window, behind the house, facing it, and close to its glass. There
 * the visitor is not a shadow but a reflection, and the same nine ratios do it.
 */
export const KNEEL = { w: 3.8, h: 2.4, up: 1.45 };
export const WINDOW = { w: 2400, h: 1500 };
export const HUB_RATIO = 1619 / 2127;
export const BODY_STEPS = 9;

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
  /** Where the visitor leans, -1 to 1. */
  lean: number;
  /** The chest, -1 to 1. */
  breath: number;
  /** 0 to 1, the light of the thing under the hand. */
  warm: number;
  /** 0 to 1, a little more day in the panes. */
  day: number;
  /** 0 to 1, how much of her there is. */
  she: number;
  /** 0 to 1, the light of the place one is about to go to. */
  far: number;
  /** The lamps across the field are out. */
  out: boolean;
  /** 0 is black. */
  light: number;
  time: number;
};

/** The pictures, added. Written into an sRGB target, so the values stay linear. */
const SCENE = `${HEAD}
uniform sampler2D uHub,uNight,uLamp,uBody,uMask;
uniform vec2 uRes; uniform vec3 uView;
uniform float uDpr,uKneel,uReveal,uStep,uBreath,uWarm,uDay,uShe,uTime,uOpen,uFar,uOut; uniform vec2 uHead;
const vec3 PAGE=vec3(0.00972,0.00972,0.01096);
float body(vec2 uv,float i){
  vec2 c=vec2(mod(i,3.),floor(i/3.)),q=clamp(uv,vec2(.003),vec2(.997));
  float r=texture(uBody,(c+q)/3.).r; return r*r;
}
// Snow: three depths, the nearest one large and soft.
float flakes(vec2 p,float n,float speed,float drift,float r,float soft,float rare){
  p.y-=uTime*speed; p.x+=uTime*drift+.06*sin(p.y*2.1+uTime*.4);
  p*=n; vec2 i=floor(p),f=fract(p)-.5; float k=h(i+n);
  if(k>rare) return 0.;
  vec2 c=(vec2(h(i+3.1),h(i+7.7))-.5)*.62; float s=r*(.55+.9*h(i+11.3));
  return smoothstep(s,s*(1.-soft),length((f-c)*vec2(1.,.86)))*(.55+.45*h(i+5.));
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr,uv,snow;
  float inside=0.,rate; vec3 hub=vec3(0.); vec2 p=vec2(0.);
  if(uKneel>.5){
    p=(px-uView.xy)/uView.z;
    uv=vec2(.5+p.x/${KNEEL.w.toFixed(2)},(p.y+${KNEEL.up.toFixed(2)})/${KNEEL.h.toFixed(2)});
    vec2 hv=vec2(p.x+.5,p.y/${HUB_RATIO.toFixed(6)}+.5);
    vec2 e=min(hv,1.-hv)*vec2(1.,${HUB_RATIO.toFixed(6)});
    float one=1./(uView.z*uDpr);
    inside=smoothstep(-one*.5,max(one*.5,.014*uReveal),min(e.x,e.y));
    hub=texture(uHub,clamp(hv,0.,1.)).rgb; snow=p*1.7; rate=.45;
  } else { uv=(px-uView.xy)/vec2(uView.z,uView.z*${(WINDOW.h / WINDOW.w).toFixed(5)}); snow=uv*vec2(1.6,1.); rate=1.; }
  // Outside is a collage: blue is how near a thing is, and near things slide a little more.
  if(uOpen>.5){ vec2 q=uv; uv=q-uHead*texture(uMask,q).b; uv=q-uHead*texture(uMask,uv).b; }
  vec3 mask=texture(uMask,uv).rgb; float air=max(mask.r,uOpen);
  vec3 night=texture(uNight,uv).rgb;
  float her=clamp(mask.g*1.35,0.,1.)*uShe*(1.-uOpen);
  night=mix(night,vec3(.017,.020,.021)+.02*night,her*.94);
  night*=1.+.22*uDay*mask.r;
  // Kneeling, what is lit up under the hand far away is the door, and the snow light it lets in.
  if(uKneel>.5) night*=1.+.40*uFar*(1.-smoothstep(.27,.36,uv.x));
  float i=floor(uStep),f=smoothstep(0.,1.,uStep-i);
  vec2 lift=vec2(0.,.0022*uBreath);
  float r=mix(body(uv+lift,i),body(uv+lift,min(i+1.,8.)),f);
  // The small room has a light of its own, and the bulb over it. The visitor's
  // shadow falls into it too: green is the lamp on that picture, blue the rest.
  hub*=mix(vec3(1.),vec3(1.05,1.,.90)*(3.*mask.b*mix(.62,1.,r)+2.*mask.g*r),uReveal);
  // Somebody that near also stands between the box and the rest of the room.
  if(uKneel>.5) night*=mix(mix(.50,1.,r),1.,mask.r);
  vec3 c=mix(night,hub,inside);
  // Across the field only the small lamp over the door goes on when the others are out.
  c+=texture(uLamp,uv).rgb*r*(1.-inside)*uReveal*(1.+.45*uFar*(1.-uKneel))*mix(1.,mask.g,uOut)*(1.-.8*her);
  float open=0.;
  if(uOpen>.5){
    vec2 q=uv*vec2(1.6,1.); q.x+=q.y*.16;
    open=flakes(q,64.,.030,.010,.17,.9,.30)*.30+flakes(q+1.3,38.,.055,.016,.15,.9,.20)*.42
        +flakes(q+7.1,19.,.105,.030,.10,.9,.12)*.50+flakes(q+4.4,5.,.26,.075,.085,1.,.10)*.16;
  }
  float near=flakes(snow,3.4,.17*rate,.035,.09,1.,.10)*.30;
  float s=flakes(snow,14.,.075*rate,.012,.12,.6,.30)*.8+flakes(snow+3.7,27.,.05*rate,.008,.15,.6,.38)*.55;
  c+=(uOpen>.5?open*.62:uKneel>.5?s*.30:s*.5+near)*air*(1.-inside)*vec3(.46,.48,.49)*uReveal;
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
    const step = ((look.lean + 1) / 2) * (BODY_STEPS - 1);
    gl.uniform1f(scene.u("uStep"), Math.min(BODY_STEPS - 1.001, Math.max(0, step)));
    gl.uniform1f(scene.u("uBreath"), look.breath);
    gl.uniform1f(scene.u("uWarm"), look.warm);
    gl.uniform1f(scene.u("uDay"), look.day);
    gl.uniform1f(scene.u("uShe"), look.she);
    gl.uniform1f(scene.u("uTime"), look.time);
    gl.uniform1f(scene.u("uOpen"), OPEN[look.view]);
    gl.uniform1f(scene.u("uFar"), look.far);
    // How far the head is turned, read from where the frame stands in the window.
    const tall = (look.size * WINDOW.h) / WINDOW.w;
    const turned = (at: number, size: number, room: number) => (size - room < 1 ? 0 : (at - (room - size) / 2) / ((size - room) / 2));
    gl.uniform2f(scene.u("uHead"), 0.0065 * turned(look.x, look.size, width), 0.004 * turned(look.y, tall, height));
    gl.uniform1f(scene.u("uOut"), look.out ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    film.develop({ amount: look.reveal, light: look.light, time: look.time, dpr });
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.scene.it);
    this.film.dispose();
  }
}
