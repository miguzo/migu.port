/**
 * A way through a place, as a row of still pictures that know how far away
 * everything in them is. Between two of them both are drawn from where
 * one really stands, and one gives way to the other. So the picture goes where
 * the hand goes, and stays where the hand stops.
 *
 * Metres, from the first place: x to the right, D straight ahead, z up.
 *
 * A folder holds walk.json and, for each shape, 00.webp, 00-z.webp and so on.
 * Grey in a -z picture is near / distance, 0 is the sky: lossless, hard edges.
 *
 * Every frame: prepare(s), keep s inside open(s), then draw(s, view(s), ...).
 * s counts stills, 1.5 is half way between the second and the third.
 */
export type Shape = "wide" | "tall";
type V3 = readonly [number, number, number];
/** Left, right, bottom, top. As tangents, or as parts of a picture. */
export type Rect = readonly [number, number, number, number];

type Still = {
  eye: V3;
  /** How far one looks down, in radians. */
  pitch: number;
  /** How far one is turned to the right, in radians. */
  yaw?: number;
  /** What the picture covers, as tangents. */
  win: Rect;
  /** Depth is kept as near / distance. */
  near: number;
  /** Metres from the beginning, where they are not evenly apart. */
  m?: number;
};
export type Way = {
  /** Where one stands first. */
  home: number;
  stills: Still[];
};
export type Walked = {
  ways: Record<Shape, Way>;
  /** The corners of a pane that can be touched, all the way round. */
  pane?: V3[];
};

/** Where one is and what one sees of it. `win` may be cut to fit a window. */
export type View = { eye: V3; pitch: number; yaw: number; win: Rect };

const COLS = 480;
const ROWS = 340;
/** The sky is as far away as this. */
const FAR = 1 / 400;
/** So many stills on either side are kept ready. */
const AHEAD = 2;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixed = <T extends readonly number[]>(a: T, b: T, t: number) => a.map((v, i) => mix(v, b[i], t)) as unknown as T;

/** A point as tangents from the middle of the look, or null behind it. */
export function seen({ eye, pitch, yaw }: Pick<View, "eye" | "pitch" | "yaw">, [x, d, z]: V3) {
  const side = x - eye[0];
  const a = side * Math.cos(yaw) - (d - eye[1]) * Math.sin(yaw);
  const b = side * Math.sin(yaw) + (d - eye[1]) * Math.cos(yaw);
  const c = z - eye[2];
  const ahead = b * Math.cos(pitch) - c * Math.sin(pitch);
  if (ahead < 0.05) return null;
  return [a / ahead, (b * Math.sin(pitch) + c * Math.cos(pitch)) / ahead] as const;
}

const MESH = `#version 300 es
precision highp float;
uniform sampler2D uDepth;
uniform vec3 uEye,uNow; uniform vec2 uPitch,uPitchNow,uYaw,uYawNow;
uniform vec4 uWin,uWinNow; uniform float uNear;
out vec3 vAt;
void main(){
  ivec2 n=ivec2(${COLS + 1},${ROWS + 1});
  vec2 uv=vec2(gl_VertexID%n.x,gl_VertexID/n.x)/vec2(n-1);
  // Never a distance between two distances: nothing is there.
  ivec2 size=textureSize(uDepth,0);
  float z=1./max(texelFetch(uDepth,min(ivec2(uv*vec2(size)),size-1),0).r/uNear,${FAR});
  vec3 p=vec3(mix(uWin.x,uWin.y,uv.x),mix(uWin.w,uWin.z,uv.y),1.)*z;
  // Every angle is its sine and its cosine.
  vec3 t=vec3(p.x,p.z*uPitch.y+p.y*uPitch.x,p.y*uPitch.y-p.z*uPitch.x);
  vec3 w=uEye+vec3(t.x*uYaw.y+t.y*uYaw.x,t.y*uYaw.y-t.x*uYaw.x,t.z)-uNow;
  vec3 r=vec3(w.x*uYawNow.y-w.y*uYawNow.x,w.x*uYawNow.x+w.y*uYawNow.y,w.z);
  vec3 q=vec3(r.x,r.y*uPitchNow.x+r.z*uPitchNow.y,r.y*uPitchNow.y-r.z*uPitchNow.x);
  vec2 mid=.5*(uWinNow.xz+uWinNow.yw),half_=.5*(uWinNow.yw-uWinNow.xz);
  const float N=.12,F=1000.;
  gl_Position=vec4((q.xy-mid*q.z)/half_,q.z*(F+N)/(F-N)-2.*F*N/(F-N),q.z);
  // Straight across the screen, not across the distance.
  vAt=vec3(uv,1.)*gl_Position.w;
}`;

const PAINT = `#version 300 es
precision highp float;
uniform sampler2D uPicture;
uniform float uPixels; // of the window, if the whole picture were in it
in vec3 vAt; out vec4 o;
void main(){
  vec2 uv=vAt.xy/vAt.z;
  vec3 c=texture(uPicture,uv).rgb;
  // Its rim, and what is only stretched between something near and what is
  // behind it, count for little: the other picture knows better.
  vec2 e=min(uv,1.-uv),x=dFdx(uv),y=dFdy(uv);
  float dense=abs(x.x*y.y-x.y*y.x)*uPixels;
  o=vec4(c,smoothstep(0.,.02,min(e.x,e.y))*mix(.02,1.,smoothstep(.2,.5,dense)));
}`;

const FLAT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

const JOIN = `#version 300 es
precision highp float;
uniform sampler2D uA,uB; uniform float uMix; out vec4 o;
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  vec4 a=texelFetch(uA,at,0),b=texelFetch(uB,at,0);
  // What the two do not agree on, like thin branches, would be seen twice.
  // There the one gives way to the other late, and quickly, but only where
  // both are sure: what is stretched must not stay.
  vec3 d=abs(sqrt(a.rgb)-sqrt(b.rgb));
  float late=smoothstep(.62,.84,uMix),m=mix(uMix*uMix*(3.-2.*uMix),late,smoothstep(.02,.07,max(d.r,max(d.g,d.b)))*smoothstep(.5,.95,min(a.a,b.a)));
  float wa=a.a*(1.-m),wb=max(b.a,.004)*m;
  o=vec4(enc((a.rgb*wa+b.rgb*wb)/max(wa+wb,1e-5))+(h(gl_FragCoord.xy)-.5)/255.,1.);
}`;

type Loaded = { picture: HTMLImageElement; depth: HTMLImageElement };
type Ready = { picture: WebGLTexture; depth: WebGLTexture };

const image = (src: string) => {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  return img.decode().then(() => img);
};

export async function loadWalk(folder: string, signal: AbortSignal): Promise<Walked> {
  const res = await fetch(`${folder}walk.json`, { signal });
  if (!res.ok) throw new Error(`walk: ${res.status}`);
  return (await res.json()) as Walked;
}

export class Stills {
  private gl: WebGL2RenderingContext;
  private mesh: WebGLProgram;
  private join: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private grid: WebGLVertexArrayObject;
  private full: WebGLVertexArrayObject;
  private count = COLS * ROWS * 6;
  private sides: { frame: WebGLFramebuffer; colour: WebGLTexture; depth: WebGLRenderbuffer }[] = [];
  private loaded = new Map<number, Loaded | null>();
  private ready = new Map<number, Ready>();
  private failed = new Set<number>();
  private gone = false;
  shape: Shape | null = null;

  /** Throws when WebGL 2 is not there. */
  constructor(private canvas: HTMLCanvasElement, private walked: Walked, private folder: string) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.mesh = this.program(MESH, PAINT);
    this.join = this.program(FLAT, JOIN);

    this.grid = gl.createVertexArray()!;
    gl.bindVertexArray(this.grid);
    const index = new Uint32Array(this.count);
    for (let j = 0, k = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++, k += 6) {
        const p = j * (COLS + 1) + i;
        index.set([p, p + 1, p + COLS + 1, p + 1, p + COLS + 2, p + COLS + 1], k);
      }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

    this.full = gl.createVertexArray()!;
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(this.join, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (let i = 0; i < 2; i++) {
      this.sides.push({ frame: gl.createFramebuffer()!, colour: gl.createTexture()!, depth: gl.createRenderbuffer()! });
    }
  }

  private program(vert: string, frag: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    return program;
  }

  /** The names in the two programs are all different. */
  private u(name: string, program = this.mesh) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(program, name));
    return this.at.get(name)!;
  }

  get way() {
    return this.walked.ways[this.shape ?? "wide"];
  }

  /** What the first picture covers. */
  first(shape: Shape = this.shape ?? "wide") {
    return this.walked.ways[shape].stills[0].win;
  }

  /** Every picture between here and the window has come. */
  whole(s: number) {
    for (let i = 0; i <= Math.min(Math.ceil(s), this.way.stills.length - 1); i++) if (!this.loaded.get(i)) return false;
    return true;
  }

  /** The other set of pictures, for a window that was turned. */
  use(shape: Shape) {
    if (this.shape === shape) return;
    this.shape = shape;
    [...this.ready.keys()].forEach((i) => this.drop(i));
    this.loaded.clear();
    this.failed.clear();
  }

  // ---------- PICTURES ----------
  private fetch(i: number) {
    const { shape } = this;
    if (this.loaded.has(i) || this.failed.has(i) || !this.way.stills[i]) return;
    this.loaded.set(i, null);
    const path = `${this.folder}${shape}/${String(i).padStart(2, "0")}`;
    Promise.all([image(`${path}.webp`), image(`${path}-z.webp`)]).then(([picture, depth]) => {
      if (!this.gone && shape === this.shape) this.loaded.set(i, { picture, depth });
    }, () => {
      if (shape !== this.shape) return;
      this.loaded.delete(i);
      this.failed.add(i);
    });
  }

  private texture(source: HTMLImageElement, colour: boolean) {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (colour) gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, source);
    if (colour) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, colour ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private drop(i: number) {
    const r = this.ready.get(i);
    if (!r) return;
    [r.picture, r.depth].forEach((t) => this.gl.deleteTexture(t));
    this.ready.delete(i);
  }

  /**
   * Called every frame. Fetches what is near first, and hands one picture to
   * the GPU at a time. Says whether something new is there to be drawn.
   */
  prepare(s: number) {
    const from = Math.floor(s);
    const wanted = Array.from({ length: this.way.stills.length }, (_, i) => i)
      .sort((a, b) => Math.abs(a - s) - Math.abs(b - s));
    // Four on their way at most: the nearest should not wait for the others.
    let busy = [...this.loaded.values()].filter((v) => !v).length;
    for (const i of wanted) {
      if (busy >= 4) break;
      if (!this.loaded.has(i) && !this.failed.has(i)) { this.fetch(i); busy++; }
    }
    for (const i of [...this.ready.keys()]) if (i < from - AHEAD || i > from + 1 + AHEAD) this.drop(i);
    for (const i of wanted) {
      if (i < from - AHEAD || i > from + 1 + AHEAD) continue;
      const l = this.loaded.get(i);
      if (!l || this.ready.has(i)) continue;
      this.ready.set(i, {
        picture: this.texture(l.picture, true),
        depth: this.texture(l.depth, false),
      });
      return true;
    }
    return false;
  }

  /** As far as one can go from here without a gap, both ways. */
  open(s: number): readonly [number, number] {
    let lo = Math.round(s);
    if (!this.ready.has(lo)) return [s, s];
    let hi = lo;
    while (this.ready.has(lo - 1)) lo--;
    while (this.ready.has(hi + 1)) hi++;
    return [lo, hi];
  }

  // ---------- WHERE ONE STANDS ----------
  /** Between two stills one is on the straight line from one to the other. */
  view(s: number): View {
    const { stills } = this.way;
    const i = Math.min(stills.length - 2, Math.max(0, Math.floor(s)));
    const a = stills[i];
    const b = stills[i + 1];
    const t = Math.min(1, Math.max(0, s - i));
    return { eye: mixed(a.eye, b.eye, t), pitch: mix(a.pitch, b.pitch, t), yaw: mix(a.yaw ?? 0, b.yaw ?? 0, t), win: mixed(a.win, b.win, t) };
  }

  /** The pane in a view, as parts of the window from its top left. */
  pane(v: View) {
    const [l, r, b, t] = v.win;
    const at = this.walked.pane?.map((p) => seen(v, p));
    if (!at || at.some((p) => !p)) return null;
    return at.map((p) => [(p![0] - l) / (r - l), (t - p![1]) / (t - b)] as const);
  }

  // ---------- DRAWING ----------
  private size(w: number, h: number) {
    const { gl, canvas } = this;
    if (canvas.width === w && canvas.height === h && this.sized) return;
    canvas.width = w;
    canvas.height = h;
    this.sized = true;
    for (const { frame, colour, depth } of this.sides) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, colour);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
  }
  private sized = false;

  /** False if a picture it needs is not there. */
  draw(s: number, v: View, width: number, height: number, dpr: number) {
    const { gl } = this;
    const last = this.way.stills.length - 1;
    const i = Math.min(last, Math.max(0, Math.floor(s + 1e-4)));
    const t = Math.min(1, Math.max(0, s - i));
    const pair = t < 1e-3 ? [i, i] : [i, i + 1];
    if (pair.some((k) => !this.ready.has(k))) return false;
    this.size(Math.round(width * dpr), Math.round(height * dpr));
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    gl.useProgram(this.mesh);
    gl.bindVertexArray(this.grid);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1i(this.u("uDepth"), 0);
    gl.uniform1i(this.u("uPicture"), 1);
    gl.uniform3f(this.u("uNow"), ...v.eye);
    gl.uniform2f(this.u("uPitchNow"), Math.sin(v.pitch), Math.cos(v.pitch));
    gl.uniform2f(this.u("uYawNow"), Math.sin(v.yaw), Math.cos(v.yaw));
    gl.uniform4f(this.u("uWinNow"), ...v.win);
    (pair[0] === pair[1] ? [pair[0]] : pair).forEach((k, side) => {
      const still = this.way.stills[k];
      const r = this.ready.get(k)!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sides[side].frame);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      [r.depth, r.picture].forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      gl.uniform3f(this.u("uEye"), ...still.eye);
      gl.uniform2f(this.u("uPitch"), Math.sin(still.pitch), Math.cos(still.pitch));
      gl.uniform2f(this.u("uYaw"), Math.sin(still.yaw ?? 0), Math.cos(still.yaw ?? 0));
      gl.uniform4f(this.u("uWin"), ...still.win);
      gl.uniform1f(this.u("uNear"), still.near);
      const [l, rr, b, tt] = still.win;
      const [vl, vr, vb, vt] = v.win;
      gl.uniform1f(this.u("uPixels"), (this.canvas.width * (rr - l) / (vr - vl)) * (this.canvas.height * (tt - b) / (vt - vb)));
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.join);
    gl.bindVertexArray(this.full);
    [0, pair[0] === pair[1] ? 0 : 1].forEach((side, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.sides[side].colour);
    });
    gl.uniform1i(this.u("uA", this.join), 0);
    gl.uniform1i(this.u("uB", this.join), 1);
    gl.uniform1f(this.u("uMix", this.join), t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  dispose() {
    this.gone = true;
    [...this.ready.keys()].forEach((i) => this.drop(i));
    const { gl } = this;
    this.sides.forEach(({ frame, colour, depth }) => {
      gl.deleteFramebuffer(frame);
      gl.deleteTexture(colour);
      gl.deleteRenderbuffer(depth);
    });
    gl.deleteProgram(this.mesh);
    gl.deleteProgram(this.join);
  }
}
