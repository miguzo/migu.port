/** What every place in the house and the field is seen through. One film, one lens. */
export const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

export const HEAD = `#version 300 es
precision highp float;
out vec4 o;
float h(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*97.31); }
`;

/** The film: light that burns past its edge, a soft old lens, a gate that is never quite still. Its grain is hub/Grain.tsx: one for the whole site. */
const FILM = `${HEAD}
uniform sampler2D uPic; uniform vec2 uRes; uniform float uFilm,uLight,uFrame; uniform vec2 uHalo;
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float asp=uRes.x/uRes.y;
  vec2 weave=vec2(h(vec2(uFrame,1.))-.5,h(vec2(uFrame,2.))-.5)*vec2(.00035,.0006)*uFilm;
  uv+=weave;
  vec2 q=(uv-.5)*vec2(asp,1.)/max(asp,1.); float out_=dot(q,q)*4.;
  float soft=uFilm*(2.0*smoothstep(.25,1.1,out_));
  vec2 fringe=(uv-.5)*.0016*uFilm*(.3+out_);
  vec3 c=vec3(textureLod(uPic,uv+fringe,soft).r,textureLod(uPic,uv,soft).g,textureLod(uPic,uv-fringe,soft).b);
  vec3 halo=vec3(0.); float sum=0.;
  for(int i=0;i<12;i++){
    float a=float(i)*2.39996,r=sqrt((float(i)+.5)/12.);
    vec3 t=textureLod(uPic,uv+vec2(cos(a)/asp,sin(a))*r*.075,5.).rgb;
    float w=1.-.6*r; halo+=max(t-uHalo.x,0.)*w; sum+=w;
  }
  halo/=sum;
  c+=halo*vec3(1.,.81,.86)*uHalo.y*uFilm;
  float y=dot(c,vec3(.2126,.7152,.0722));
  c=mix(c,mix(vec3(y),c,.84),uFilm);
  c=mix(c,c/(1.+max(c-.55,0.)*.55),uFilm);
  vec3 d=enc(c);
  // Black is never quite black, and leans to green.
  d=mix(d,d*.955+vec3(.026,.030,.028),uFilm);
  o=vec4(d*uLight,1.);
}`;

export class Program {
  readonly it: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: WebGL2RenderingContext, frag: string) {
    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    this.it = p;
  }
  u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.it, name));
    return this.at.get(name)!;
  }
}

export type Exposure = {
  /** 0: the picture as it is. 1: on film. */
  amount: number;
  /** 0 is black. */
  light: number;
  /** Seconds. The gate moves eighteen times in one, as pictures do. */
  time: number;
  dpr: number;
  /** From how bright on it burns past its edge, and how much. A room full of light needs less. */
  halo?: readonly [number, number];
};

/** Draw into `open`, then `develop`. Uses texture unit 5. */
export class Film {
  private it: Program;
  private target: WebGLTexture;
  private frame: WebGLFramebuffer;
  private size = "";

  constructor(private gl: WebGL2RenderingContext) {
    this.it = new Program(gl, FILM);
    this.target = gl.createTexture()!;
    this.frame = gl.createFramebuffer()!;
    gl.useProgram(this.it.it);
    gl.uniform1i(this.it.u("uPic"), 5);
  }

  open(w: number, h: number) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE5);
    if (this.size !== `${w} ${h}`) {
      this.size = `${w} ${h}`;
      gl.canvas.width = w;
      gl.canvas.height = h;
      gl.bindTexture(gl.TEXTURE_2D, this.target);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
  }

  develop({ amount, light, time, halo = [0.16, 0.42] }: Exposure) {
    const { gl, it } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.target);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.useProgram(it.it);
    gl.uniform2f(it.u("uRes"), gl.canvas.width, gl.canvas.height);
    gl.uniform1f(it.u("uFilm"), amount);
    gl.uniform1f(it.u("uLight"), light);
    gl.uniform1f(it.u("uFrame"), Math.floor(time * 18) % 997);
    gl.uniform2f(it.u("uHalo"), halo[0], halo[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.deleteTexture(this.target);
    this.gl.deleteFramebuffer(this.frame);
    this.gl.deleteProgram(this.it.it);
  }
}

/** One triangle over everything. */
export function cover(gl: WebGL2RenderingContext) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

const JOIN = `${HEAD}
uniform sampler2D uUnder,uOver; uniform vec2 uRes; uniform float uMix;
void main(){ vec2 uv=gl_FragCoord.xy/uRes; uv.y=1.-uv.y; o=vec4(mix(texture(uUnder,uv).rgb,texture(uOver,uv).rgb,uMix),1.); }`;

/** Puts the canvases of another renderer on the same film. */
export class Projector {
  private gl: WebGL2RenderingContext;
  private join: Program;
  private film: Film;
  private pictures: WebGLTexture[];

  /** Throws when WebGL 2 is not there. */
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    cover(gl);
    this.join = new Program(gl, JOIN);
    this.film = new Film(gl);
    gl.useProgram(this.join.it);
    gl.uniform1i(this.join.u("uUnder"), 0);
    gl.uniform1i(this.join.u("uOver"), 1);
    this.pictures = [0, 1].map((unit) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
  }

  /** Only in the very frame that has painted it: a canvas forgets. */
  take(which: 0 | 1, source: HTMLCanvasElement) {
    const { gl } = this;
    if (!source.width || !source.height) return;
    gl.activeTexture(gl.TEXTURE0 + which);
    gl.bindTexture(gl.TEXTURE_2D, this.pictures[which]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  draw(over: number, width: number, height: number, exposure: Exposure) {
    const { gl, join, film, pictures } = this;
    film.open(Math.round(width * exposure.dpr), Math.round(height * exposure.dpr));
    gl.useProgram(join.it);
    pictures.forEach((t, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.uniform2f(join.u("uRes"), gl.canvas.width, gl.canvas.height);
    gl.uniform1f(join.u("uMix"), over);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    film.develop(exposure);
  }

  dispose() {
    this.pictures.forEach((t) => this.gl.deleteTexture(t));
    this.film.dispose();
    this.gl.deleteProgram(this.join.it);
  }
}
