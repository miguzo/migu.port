/**
 * Everything the visitor sees, in one pass: the wall of the hub, the hole in
 * it, and behind the hole the room, added up light by light in linear light.
 */
import { frameField, noise, tearField, type Approach, type Point } from "./hole";
import type { Frame } from "./plan";
import { FRAG, VERT } from "./shaders";
import type { Images } from "./standins";

export type Look = {
  way: Approach;
  frame: Frame;
  /** CSS pixels for a tangent of 1. */
  focal: number;
  /** 1, up to 1.3 towards the window. */
  lean: number;
  /** Where the eye has turned, in tangents, and the paper with it, in pixels. */
  look: { x: number; y: number };
  shift: { x: number; y: number };
  /** The four rows, 0 to 1. */
  rows: number[];
  exposure: number;
  /** 0: eyes shut. Only for somebody who starts here. */
  lids: number;
  press: { x: number; y: number; amount: number };
  /** Which drawing of the person, 0 to 15, with fractions. */
  pose: readonly [number, number, number];
  /** Seconds. Negative: nothing moves by itself. */
  time: number;
};

/** How much of each row reaches the paper of the hole. */
const REACH = [0.52, 0.26, 0.14, 0.08];

/** The light of the room on the back of the paper. */
export function behind({ rows, exposure, lids }: Look) {
  const tubes = rows.reduce((sum, v, i) => sum + v * REACH[i], 0);
  const c = [0.95 * tubes + 0.0026, tubes + 0.005, 0.97 * tubes + 0.0102];
  return c.map((v) => v * exposure * lids);
}

const UNITS = [
  "uRow0", "uRow1", "uRow2", "uRow3", "uMachine", "uSnow", "uGlass", "uOutside", "uPerson",
  "uHub", "uStrip", "uNoise", "uTear", "uFrame",
] as const;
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

  put(images: Images) {
    const { gl } = this;
    images.rows.forEach((image, i) => this.colour(UNITS[i], image));
    this.colour("uMachine", images.machine);
    this.colour("uSnow", images.snow);
    this.colour("uOutside", images.outside);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.colour("uPerson", images.person);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // A mask, not a colour.
    this.bind("uGlass");
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, images.glass);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.clamp(gl.LINEAR_MIPMAP_LINEAR);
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
    one("uDazzle", way.dazzle);
    one("uShut", way.shut);
    two("uCover", look.frame.hx, look.frame.hy);
    one("uFocal", look.focal);
    one("uLean", look.lean);
    two("uLook", look.look.x, look.look.y);
    two("uShift", look.shift.x, look.shift.y);
    gl.uniform4f(this.u("uRows"), look.rows[0], look.rows[1], look.rows[2], look.rows[3]);
    one("uExposure", look.exposure);
    one("uLids", look.lids);
    const [r, g, b] = behind(look);
    gl.uniform3f(this.u("uBehind"), r, g, b);
    gl.uniform3f(this.u("uPress"), look.press.x, look.press.y, look.press.amount);
    one("uTime", look.time);
    one("uHubLod", Math.max(0, Math.log2(this.hubWidth / (2127 * way.k * dpr)) - 0.25));
    two("uPose", look.pose[0], look.pose[1]);
    one("uPoseMix", look.pose[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.program);
  }
}
