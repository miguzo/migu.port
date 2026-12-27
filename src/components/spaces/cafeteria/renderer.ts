/**
 * Everything the visitor sees, in one pass: the wall of the hub, the hole in
 * it, and behind the hole the room, in linear light.
 */
import { frameField, noise, tearField, type Approach, type Point } from "./hole";
import type { Frame } from "./plan";
import { sheet } from "./pictures";
import { FRAG, VERT } from "./shaders";

export type Look = {
  way: Approach;
  frame: Frame;
  /** CSS pixels for a tangent of 1. */
  focal: number;
  /** Where the flat pictures are looked at, in tangents from their middle. */
  up: { x: number; y: number };
  yaw: number;
  pitch: number;
  /** The other place one can look around from. `at` 1: one is there. */
  pane: { at: number; yaw: number; pitch: number };
  /** The light of the room, 0 to 1, and how far the eyes are used to the dark. */
  lamps: number;
  eyes: number;
  /** The room behind the strip is dark. */
  off: boolean;
  /** From the hole, on the way, from the table. They add up to 1. */
  blend: readonly [number, number, number];
  /** 0: only the slice that the hub shows. */
  seen: number;
  /** 1: eyes that come out of the dark. */
  glare: number;
  /** 0: eyes shut. Only for somebody who starts here. */
  lids: number;
  /** 1: the frame stands around the window. More: it has gone past. */
  away: number;
  /** 0: the frame has dissolved. */
  paper: number;
  /** The paper is on the sides. */
  sides: boolean;
  press: { x: number; y: number; amount: number };
};

/** The light of the room on the back of the paper. */
export const behind = ({ glare, lids, lamps }: Look) =>
  [0.952, 1.005, 0.98].map((v) => v * (1 + 0.4 * glare) * lids * (0.05 + 0.95 * lamps));

const UNITS = [
  "uView", "uFilm", "uRound", "uSlit", "uHub", "uStrip", "uNoise", "uTear", "uFrame", "uPane", "uDark",
] as const;
export type Slot = "uView" | "uRound" | "uSlit" | "uPane" | "uDark";
type Unit = (typeof UNITS)[number];

export class CafeteriaRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private textures = new Map<Unit, WebGLTexture>();
  private hubWidth = 1;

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

    // Something empty and valid everywhere, until the real thing lands.
    UNITS.forEach((unit, i) => {
      this.textures.set(unit, gl.createTexture()!);
      this.bind(unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      this.clamp(gl.LINEAR);
      gl.uniform1i(this.u(unit), i);
    });
    const { data, size } = noise();
    this.bind("uNoise");
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.field("uTear", tearField());
  }

  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }

  private bind(unit: Unit) {
    this.gl.activeTexture(this.gl.TEXTURE0 + UNITS.indexOf(unit));
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.textures.get(unit)!);
  }

  private clamp(min: number) {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private field(unit: Unit, { data, w, h }: { data: Float32Array; w: number; h: number }) {
    const { gl } = this;
    this.bind(unit);
    // Half floats: every WebGL 2 can filter those.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, data);
    this.clamp(gl.LINEAR);
  }

  /** Decoded to linear by the texture unit itself, before filtering. */
  private colour(unit: Unit, image: TexImageSource) {
    const { gl } = this;
    this.bind(unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.clamp(gl.LINEAR_MIPMAP_LINEAR);
  }

  picture(unit: Slot, image: HTMLImageElement) {
    const limit = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
    if (image.naturalWidth <= limit) {
      this.colour(unit, image);
      return;
    }
    const small = sheet(limit, (image.naturalHeight * limit) / image.naturalWidth);
    small.getContext("2d")?.drawImage(image, 0, 0, small.width, small.height);
    this.colour(unit, small);
  }

  /** The frame it is at. Decoded in the shader: this has to be quick. */
  film(video: HTMLVideoElement) {
    const { gl } = this;
    this.bind("uFilm");
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  /** The hub picture, and the rolled strip as it was painted over it. */
  hub(image: HTMLImageElement, strip: HTMLCanvasElement | null) {
    const { gl } = this;
    this.colour("uHub", image);
    // naturalWidth is corrected by `sizes`. The file itself may be larger.
    this.hubWidth = Number(/[?&]w=(\d+)/.exec(image.currentSrc)?.[1]) || image.naturalWidth;
    if (!strip) return;
    this.bind("uStrip");
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, strip);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.clamp(gl.LINEAR);
  }

  outline(points: Point[], vw: number, vh: number) {
    this.field("uFrame", frameField(points, vw, vh));
  }

  draw(look: Look, width: number, height: number, dpr: number) {
    const { gl, canvas } = this;
    const { way } = look;
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const one = (name: string, v: number) => gl.uniform1f(this.u(name), v);
    const two = (name: string, x: number, y: number) => gl.uniform2f(this.u(name), x, y);
    gl.viewport(0, 0, w, h);
    two("uRes", w, h);
    one("uDpr", dpr);
    two("uHole", way.x, way.y);
    one("uK", way.k);
    one("uNear", way.near);
    one("uOpen", way.open);
    one("uClose", way.close);
    one("uShut", way.shut);
    one("uAway", look.away);
    one("uPaper", look.paper);
    one("uSides", look.sides ? 1 : 0);
    gl.uniform3f(this.u("uBlend"), look.blend[0], look.blend[1], look.blend[2]);
    one("uSeen", look.seen);
    two("uCover", look.frame.hx, look.frame.hy);
    one("uFocal", look.focal);
    two("uUp", look.up.x, look.up.y);
    two("uTurn", look.yaw, look.pitch);
    one("uAt", look.pane.at);
    two("uTurnAt", look.pane.yaw, look.pane.pitch);
    one("uLamps", look.lamps);
    one("uEyes", look.eyes);
    one("uOff", look.off ? 1 : 0);
    one("uGlare", look.glare);
    one("uLids", look.lids);
    const [r, g, b] = behind(look);
    gl.uniform3f(this.u("uBehind"), r, g, b);
    gl.uniform3f(this.u("uPress"), look.press.x, look.press.y, look.press.amount);
    one("uHubLod", Math.max(0, Math.log2(this.hubWidth / (2127 * way.k * dpr)) - 0.25));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.program);
  }
}
