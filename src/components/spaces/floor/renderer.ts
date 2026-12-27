/**
 * Adds the light passes of the floor together, in linear light, around the
 * real hub picture.
 *
 * Units. One "hub" is the width of the hub picture. The rendered frame is
 * FRAME.w x FRAME.h hubs and the centre of the picture sits FRAME.up hubs below
 * its top edge. The camera is the same as the picture's, only wider, so moving
 * back is nothing but a change of scale and there is never a seam to hide.
 */
export const FRAME = { w: 3.0, h: 2.7, up: 1.15 };
export const HUB_RATIO = 1619 / 2127;
/** The lamp was rendered at this many places along its swing. */
export const LAMP_STEPS = 9;
/** Furthest the lamp swings, in degrees, each way. */
export const LAMP_REACH = 30;

export type Look = {
  /** Centre of the hub picture in the window, CSS pixels. */
  x: number;
  y: number;
  /** Width of the hub picture, CSS pixels. */
  hub: number;
  /** 0: only the picture on the page colour. 1: the whole room. */
  reveal: number;
  /** 0 to 1. */
  lamp: number;
  /** Degrees, -LAMP_REACH to LAMP_REACH. */
  angle: number;
  /** 0 to 1, dips when somebody passes in front of the light next door. */
  door: number;
  /** 0 to 1, the box answering a cursor. */
  warm: number;
  /** Seconds, for the steam. Negative: no steam. */
  time: number;
};

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uHub,uNight,uDoor,uLamp,uSwing;
uniform vec2 uRes; uniform vec3 uView;
uniform float uDpr,uReveal,uOn,uStep,uDoorOn,uWarm,uTime,uHasLamp;
out vec4 o;
const vec3 PAGE=vec3(0.00972,0.00972,0.01096);
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
// One of the nine places of the lamp: its light divided by the average light.
float swing(vec2 uv,float i){
  vec2 c=vec2(mod(i,3.),floor(i/3.)),q=clamp(uv,vec2(.002),vec2(.998));
  float r=texture(uSwing,(c+q)/3.).r; return r*r*4.;
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
  vec2 p=(px-uView.xy)/uView.z;
  vec2 uv=vec2(.5+p.x/3.0,(p.y+1.15)/2.7);
  vec2 hv=vec2(p.x+.5,p.y/${HUB_RATIO.toFixed(6)}+.5);
  vec2 gx=dFdx(uv),gy=dFdy(uv);
  vec2 e=min(hv,1.-hv)*vec2(1.,${HUB_RATIO.toFixed(6)});
  float one=1./(uView.z*uDpr);
  float inside=smoothstep(-one*.5,max(one*.5,.014*uReveal),min(e.x,e.y));
  vec3 hub=textureGrad(uHub,clamp(hv,0.,1.),dFdx(hv),dFdy(hv)).rgb;
  vec3 c=mix(textureGrad(uNight,uv,gx,gy).rgb,hub,inside);
  float box=smoothstep(.62,.40,abs(p.x))*smoothstep(-.56,-.40,p.y)*smoothstep(.44,.36,p.y);
  c*=1.+.16*uWarm*box;
  c+=textureGrad(uDoor,uv,gx,gy).rgb*uDoorOn*1.15*uReveal;
  if(uHasLamp>.5&&uOn>0.){
    float i=floor(uStep),f=smoothstep(0.,1.,uStep-i);
    float r=mix(swing(uv,i),swing(uv,min(i+1.,8.)),f);
    c=c*mix(1.,.94,uOn)+textureGrad(uLamp,uv,gx,gy).rgb*r*uOn*1.55;
  }
  if(uTime>=0.){ // the cup is still warm
    vec2 s=p-vec2(.905,.775); s.y=-s.y;
    if(s.y>-.02&&s.y<.30&&abs(s.x)<.16){
      float up=clamp(s.y/.28,0.,1.),w=.012+.045*up;
      float bend=(n(vec2(s.y*9.-uTime*.35,uTime*.12))-.5)*.10*up;
      float d=fbm(vec2((s.x-bend)*30.,s.y*11.-uTime*.55)+fbm(vec2(s.x*18.,s.y*14.-uTime*.4))*1.6);
      float a=exp(-pow((s.x-bend)/w,2.))*smoothstep(-.02,.03,s.y)*pow(1.-up,1.4)*smoothstep(.38,.78,d);
      c+=a*(vec3(.030,.036,.052)+uOn*vec3(.20,.13,.075))*uReveal;
    }
  }
  // The room comes out of the dark from the picture outwards: the walls that
  // touch it are solid at once, the window across the room comes last.
  float away=length(max(vec2(abs(p.x)-.5,abs(p.y)-.3806),0.));
  c=mix(c,mix(PAGE,c,smoothstep(0.,1.,uReveal*4.2-away*2.4)),1.-inside);
  // Only the lamp can push a surface past white. Without it nothing is touched.
  c=mix(c,.62+.38*(1.-exp(-(c-.62)/.38)),step(.62,c)*uOn);
  o=vec4(enc(c)+(h(gl_FragCoord.xy)-.5)/255.*uReveal,1.);
}`;

export type Slot = "hub" | "night" | "door" | "lamp" | "swing";
const SLOTS: Slot[] = ["hub", "night", "door", "lamp", "swing"];
const UNIFORM: Record<Slot, string> = {
  hub: "uHub", night: "uNight", door: "uDoor", lamp: "uLamp", swing: "uSwing",
};

export class FloorRenderer {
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

  put(slot: Slot, image: TexImageSource) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + SLOTS.indexOf(slot));
    // The swing is a ratio, not a colour. The others are decoded to linear by
    // the texture unit itself, before filtering, which is the right order.
    if (slot === "swing") {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.have.add(slot);
  }

  get lampReady() {
    return this.have.has("lamp") && this.have.has("swing");
  }

  draw(look: Look, width: number, height: number, dpr: number) {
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
    gl.uniform1f(this.u("uReveal"), look.reveal);
    gl.uniform1f(this.u("uOn"), look.lamp);
    gl.uniform1f(this.u("uHasLamp"), this.lampReady ? 1 : 0);
    const step = ((look.angle + LAMP_REACH) / (2 * LAMP_REACH)) * (LAMP_STEPS - 1);
    gl.uniform1f(this.u("uStep"), Math.min(LAMP_STEPS - 1.001, Math.max(0, step)));
    gl.uniform1f(this.u("uDoorOn"), look.door);
    gl.uniform1f(this.u("uWarm"), look.warm);
    gl.uniform1f(this.u("uTime"), look.time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.program);
  }
}
