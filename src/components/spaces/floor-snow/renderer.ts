/**
 * The hub picture in its window, and the daylight around it, added together in
 * linear light.
 */
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import { EMPTY, HUB_RATIO, type Frame } from "./frame";

export type Look = {
  /** Centre of the hub picture in the window, CSS pixels. */
  x: number;
  y: number;
  /** Width of the hub picture, CSS pixels. */
  hub: number;
  /** 0: only the picture on the page colour. 1: everything around it. */
  reveal: number;
  /** 0: the television as it is in the hub. 1: nobody is on it. */
  empty: number;
  /** A hand on the pane, in hubs from the centre of the picture. */
  hand: { x: number; y: number; r: number };
  /** 0 to 1: how far the light on the pane has gone from under it. */
  clear: number;
  /** 0 to 1: the breath that stays where it was. */
  fog: number;
};

const f = (n: number) => n.toFixed(6);
const [L, T, R, B] = EMPTY;

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uHub,uSnow,uGlass,uEmpty;
uniform vec2 uRes; uniform vec3 uView;
uniform vec4 uFrame; // width, height, left, up
uniform float uDpr,uReveal,uGone,uClear,uFog;
uniform vec3 uHand;
out vec4 o;
const vec3 PAGE=vec3(0.00972,0.00972,0.01096);
const float RATIO=${f(HUB_RATIO)};
const vec2 AT=vec2(${f(L / PICTURE_W)},${f(T / PICTURE_H)}),SIZE=vec2(${f((R - L) / PICTURE_W)},${f((B - T) / PICTURE_H)});
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
  vec2 p=(px-uView.xy)/uView.z;
  vec2 uv=(p+uFrame.zw)/uFrame.xy;
  vec2 hv=vec2(p.x,p.y/RATIO)+.5;
  vec2 gx=dFdx(uv),gy=dFdy(uv),hx=dFdx(hv),hy=dFdy(hv);
  vec2 e=min(hv,1.-hv)*vec2(1.,RATIO);
  float one=1./(uView.z*uDpr);
  float inside=smoothstep(-one*.5,max(one*.5,.014*uReveal),min(e.x,e.y));
  vec3 hub=textureGrad(uHub,clamp(hv,0.,1.),hx,hy).rgb;
  // The patch is the picture again but for her. Its rim is where they meet.
  vec2 q=(hv-AT)/SIZE;
  vec2 rim=smoothstep(vec2(0.),vec2(.08,.02),min(q,1.-q));
  hub=mix(hub,textureGrad(uEmpty,clamp(q,0.,1.),hx/SIZE,hy/SIZE).rgb,rim.x*rim.y*uGone);
  vec3 c=mix(textureGrad(uSnow,uv,gx,gy).rgb,hub,inside);
  // Under a hand there is nothing for the pane to give back.
  vec2 near=(p-uHand.xy)/uHand.z;
  float under=uClear*(1.-smoothstep(.55,1.45,length(near)));
  c+=textureGrad(uGlass,uv,gx,gy).rgb*uReveal*(1.-under);
  if(uFog>0.){
    // Thin, uneven, and gone from its rim first.
    float grain=.6*n(near*2.6+3.)+.4*n(near*7.+9.);
    float fog=1.-smoothstep(.1+.25*uFog,.7+.6*uFog,length(near*vec2(1.12,.92))+.5*(.6-grain));
    c=mix(c,vec3(.36,.385,.40),.34*fog*uFog*(.65+.35*grain)*(1.-.75*under));
  }
  // The day arrives from the picture outwards. What touches it is there first.
  vec2 far=max(max(uFrame.zw,uFrame.xy-uFrame.zw)-vec2(.5,.5*RATIO),vec2(.01));
  float away=length(max(vec2(abs(p.x)-.5,abs(p.y)-.5*RATIO),0.))/length(far);
  c=mix(c,mix(PAGE,c,smoothstep(0.,1.,uReveal*3.6-away*2.6)),1.-inside);
  o=vec4(enc(min(c,1.))+(h(gl_FragCoord.xy)-.5)/255.*uReveal,1.);
}`;

export type Slot = "hub" | "snow" | "glass" | "empty";
const SLOTS: Slot[] = ["hub", "snow", "glass", "empty"];
const UNIFORM: Record<Slot, string> = { hub: "uHub", snow: "uSnow", glass: "uGlass", empty: "uEmpty" };

export class SnowRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private have = new Set<Slot>();
  private textures: WebGLTexture[] = [];

  /** Throws when WebGL 2 is not there. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    this.program = program;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);

    // Something black and valid in every slot, until the real picture lands.
    SLOTS.forEach((slot, i) => {
      const t = gl.createTexture()!;
      this.textures.push(t);
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.uniform1i(this.u(UNIFORM[slot]), i);
    });
  }

  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }

  /** Decoded to linear by the texture unit itself, before filtering. */
  put(slot: Slot, image: HTMLImageElement) {
    const { gl } = this;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    let source: TexImageSource = image;
    const over = Math.max(image.naturalWidth, image.naturalHeight) / limit;
    if (over > 1) {
      const small = document.createElement("canvas");
      small.width = Math.floor(image.naturalWidth / over);
      small.height = Math.floor(image.naturalHeight / over);
      small.getContext("2d")?.drawImage(image, 0, 0, small.width, small.height);
      source = small;
    }
    gl.activeTexture(gl.TEXTURE0 + SLOTS.indexOf(slot));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.have.add(slot);
  }

  draw(look: Look, frame: Frame, width: number, height: number, dpr: number) {
    const { gl, canvas } = this;
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.u("uRes"), w, h);
    gl.uniform1f(this.u("uDpr"), dpr);
    gl.uniform3f(this.u("uView"), look.x, look.y, look.hub);
    gl.uniform4f(this.u("uFrame"), frame.w, frame.h, frame.left, frame.up);
    gl.uniform1f(this.u("uReveal"), look.reveal);
    gl.uniform1f(this.u("uGone"), this.have.has("empty") ? look.empty : 0);
    gl.uniform3f(this.u("uHand"), look.hand.x, look.hand.y, look.hand.r);
    gl.uniform1f(this.u("uClear"), look.clear);
    gl.uniform1f(this.u("uFog"), look.fog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.program);
  }
}
