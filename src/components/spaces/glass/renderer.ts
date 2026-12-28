import { COPY, FILM_FRAG, FULL, STAMP_FRAG, STAMP_VERT, STEP, VIEW, WATER_FRAG, WATER_VERT } from "./shaders";
import type { Pictures } from "./standins";
import { fromUnit, MAX_DROPS, MAX_PUFFS, OPENING, toUnit, type Blow, type Layout, type Look, type Move, type Stroke, type Surface } from "./surface";

/** Texels of the glass itself, at most. The picture on top is full size. */
const MAX_TEXELS = 720000;
/** The water needs more: its light is in its edges. */
const MAX_WATER = 1700000;
/** Runs close slowly: a few steps a second are enough, and exact in eight bits. */
const DRY_EVERY = 0.2;
const MAX_STAMPS = 1024;

type Program = { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type State = { fog: WebGLTexture; marks: WebGLTexture; both: WebGLFramebuffer; fogOnly: WebGLFramebuffer; marksOnly: WebGLFramebuffer };
type Sheet = { texture: WebGLTexture; target: WebGLFramebuffer; w: number; h: number };

const PICTURES = ["hub", "face", "mask", "veiled", "leather", "droplets", "noise"] as const;
type Slot = (typeof PICTURES)[number];
const UNIT: Record<Slot, number> = { hub: 2, face: 3, mask: 4, veiled: 5, leather: 6, droplets: 7, noise: 8 };
const NAME: Record<Slot, string> = {
  hub: "uHub", face: "uFacePicture", mask: "uMask", veiled: "uVeiled", leather: "uLeather", droplets: "uDroplets", noise: "uNoise",
};
const WATER_UNIT = 9;

export class GlassRenderer implements Surface {
  private gl: WebGL2RenderingContext;
  private programs: Record<"step" | "stamp" | "film" | "water" | "copy" | "view", Program>;
  private full: WebGLVertexArrayObject;
  private stamps: WebGLVertexArrayObject;
  private stampBuffer: WebGLBuffer;
  private marks: number[] = [];
  private films: number[] = [];
  private water: Sheet | null = null;
  private states: State[] = [];
  private textures: WebGLTexture[] = [];
  private buffers: WebGLBuffer[] = [];
  private size = { w: 0, h: 0 };
  private hubSize = { w: 1, h: 1 };
  private layout!: Layout;
  private dpr = 1;
  private deep: boolean;
  private first = true;
  /** The mist that is on it before anybody has touched it. */
  private fresh = 0;
  private owed = 0;
  private blown: Blow | null = null;

  /** Throws when WebGL 2 is not there. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.deep = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    this.programs = {
      step: this.program(FULL, STEP),
      stamp: this.program(STAMP_VERT, STAMP_FRAG),
      film: this.program(STAMP_VERT, FILM_FRAG),
      water: this.program(WATER_VERT, WATER_FRAG),
      copy: this.program(FULL, COPY),
      view: this.program(FULL, VIEW),
    };

    this.full = gl.createVertexArray()!;
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.stamps = gl.createVertexArray()!;
    gl.bindVertexArray(this.stamps);
    this.stampBuffer = this.buffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stampBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_STAMPS * 32, gl.DYNAMIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }

    gl.useProgram(this.programs.step.id);
    gl.uniform1i(this.programs.step.at("uFog"), 0);
    gl.uniform1i(this.programs.step.at("uMarks"), 1);
    gl.uniform1i(this.programs.step.at("uNoise"), UNIT.noise);
    const view = this.programs.view;
    gl.useProgram(view.id);
    gl.uniform1i(view.at("uFog"), 0);
    gl.uniform1i(view.at("uMarks"), 1);
    gl.uniform1i(view.at("uWater"), WATER_UNIT);
    for (const slot of PICTURES) gl.uniform1i(view.at(NAME[slot]), UNIT[slot]);
  }

  private buffer() {
    const b = this.gl.createBuffer()!;
    this.buffers.push(b);
    return b;
  }

  private program(vert: string, frag: string): Program {
    const { gl } = this;
    const id = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(id, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(id, 0, vert === FULL ? "a" : "aLine");
    if (vert !== FULL) gl.bindAttribLocation(id, 1, "aKind");
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id) ?? "link");
    const known = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      at: (name) => {
        if (!known.has(name)) known.set(name, gl.getUniformLocation(id, name));
        return known.get(name)!;
      },
    };
  }

  /** The pictures, and the hub picture they continue from. */
  put(pictures: Pictures, hub: HTMLImageElement) {
    const { gl } = this;
    this.hubSize = { w: hub.naturalWidth, h: hub.naturalHeight };
    for (const slot of PICTURES) {
      const image = slot === "hub" ? hub : pictures[slot];
      const colour = slot === "hub" || slot === "face" || slot === "veiled";
      const tile = slot === "leather" || slot === "droplets" || slot === "noise";
      const t = gl.createTexture()!;
      this.textures.push(t);
      gl.activeTexture(gl.TEXTURE0 + UNIT[slot]);
      gl.bindTexture(gl.TEXTURE_2D, t);
      // Colours are decoded to linear by the texture unit, before filtering.
      gl.texImage2D(gl.TEXTURE_2D, 0, colour ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const wrap = tile ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    }
  }

  private state(w: number, h: number): State {
    const { gl } = this;
    const texture = () => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (this.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const target = (...to: WebGLTexture[]) => {
      const f = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      to.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      gl.drawBuffers(to.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      return f;
    };
    const fog = texture();
    const marks = texture();
    const both = target(fog, marks);
    // Some phones announce half floats and then refuse to draw into them.
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      if (!this.deep) throw new Error("No render target");
      gl.deleteTexture(fog);
      gl.deleteTexture(marks);
      gl.deleteFramebuffer(both);
      this.deep = false;
      return this.state(w, h);
    }
    return { fog, marks, both, fogOnly: target(fog), marksOnly: target(marks) };
  }

  private drop(s: State) {
    const { gl } = this;
    [s.fog, s.marks].forEach((t) => gl.deleteTexture(t));
    [s.both, s.fogOnly, s.marksOnly].forEach((f) => gl.deleteFramebuffer(f));
  }

  /** What stands on the glass, drawn again for every picture. */
  private sheet(w: number, h: number): Sheet {
    const { gl } = this;
    const old = this.water;
    if (old && old.w === w && old.h === h) return old;
    if (old) {
      gl.deleteTexture(old.texture);
      gl.deleteFramebuffer(old.target);
    }
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + WATER_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (this.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const target = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    this.water = { texture, target, w, h };
    return this.water;
  }

  resize(layout: Layout, dpr: number, texels = MAX_TEXELS, move?: Move) {
    const { gl } = this;
    const was = this.layout?.pane;
    this.layout = layout;
    this.dpr = dpr;
    const cw = Math.round(layout.w * dpr);
    const ch = Math.round(layout.h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    const area = layout.pane.w * layout.pane.h;
    const fine = Math.min(dpr, Math.sqrt((MAX_WATER * texels) / MAX_TEXELS / area));
    this.sheet(Math.round(layout.pane.w * fine), Math.round(layout.pane.h * fine));
    const k = Math.min(dpr, Math.sqrt(texels / area));
    const w = Math.round(layout.pane.w * k);
    const h = Math.round(layout.pane.h * k);
    if (this.states.length && Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2 && !move) return;
    const old = this.states;
    this.size = { w, h };
    this.states = [this.state(w, h), this.state(w, h)];
    if (!old.length) { this.fresh = move?.fog ?? 0; return; }
    // What was written stays.
    gl.useProgram(this.programs.copy.id);
    gl.uniform1i(this.programs.copy.at("uFrom"), 0);
    const { pane } = layout;
    if (move) {
      const kx = 1 / (move.s * was.w);
      const ky = 1 / (move.s * was.h);
      gl.uniform4f(this.programs.copy.at("uMove"), pane.w * kx, pane.h * ky, -move.x * kx, -move.y * ky);
    } else gl.uniform4f(this.programs.copy.at("uMove"), 1, 1, 0, 0);
    gl.bindVertexArray(this.full);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    for (const which of ["fog", "marks"] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, which === "fog" ? this.states[0].fogOnly : this.states[0].marksOnly);
      gl.bindTexture(gl.TEXTURE_2D, old[0][which]);
      gl.uniform1f(this.programs.copy.at("uFresh"), move && which === "fog" ? move.fog : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    old.forEach((s) => this.drop(s));
  }

  blow(b: Blow) { this.blown = b; }

  wipe(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, { seed, ran }: Stroke) {
    this.marks.push(x0, y0, x1, y1, r0, r1, 0, 1);
    this.films.push(x0, y0, x1, y1, r0, r1, seed, ran);
  }

  run(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, full: number) {
    this.marks.push(x0, y0, x1, y1, r0, r1, 1, full);
  }

  /** Many small things into one texture. */
  private stamp(which: "stamp" | "film" | "water", list: number[], into: WebGLFramebuffer, w: number, h: number) {
    const { gl } = this;
    const p = this.programs[which];
    gl.useProgram(p.id);
    gl.uniform2f(p.at("uPane"), this.layout.pane.w, this.layout.pane.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(this.stamps);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stampBuffer);
    gl.enable(gl.BLEND);
    // The deepest mark and the thinnest film win, so a line never shows its joints. Water adds up.
    gl.blendEquation(which === "stamp" ? gl.MAX : which === "film" ? gl.MIN : gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = 0; i < list.length; i += MAX_STAMPS * 8) {
      const part = new Float32Array(list.slice(i, i + MAX_STAMPS * 8));
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, part);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.length / 8);
    }
    gl.disable(gl.BLEND);
  }

  step(dt: number) {
    const { gl } = this;
    this.owed += dt;
    const dry = this.owed >= DRY_EVERY ? this.owed : 0;
    const b = this.blown;
    // The marks of this frame can wait under a finger: nothing to work out.
    if (dry || b || this.first) {
      const p = this.programs.step;
      gl.useProgram(p.id);
      gl.uniform2f(p.at("uPane"), this.layout.pane.w, this.layout.pane.h);
      gl.uniform1f(p.at("uDry"), dry);
      gl.uniform1f(p.at("uDt"), dt);
      gl.uniform1f(p.at("uFirst"), this.first ? 1 : 0);
      gl.uniform1f(p.at("uFresh"), this.fresh);
      gl.uniform4f(p.at("uBlow"), b?.x ?? 0, b?.y ?? 0, b?.rx ?? 1, b?.ry ?? 1);
      gl.uniform1f(p.at("uRate"), b?.rate ?? 0);
      gl.uniform1f(p.at("uGentle"), b?.gentle ? 1 : 0);
      const [from, to] = this.states;
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.both);
      gl.viewport(0, 0, this.size.w, this.size.h);
      this.bind(from);
      gl.bindVertexArray(this.full);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.states = [to, from];
      if (dry) this.owed = 0;
      this.first = false;
      this.blown = null;
    }
    if (!this.marks.length) return;
    this.stamp("stamp", this.marks, this.states[0].marksOnly, this.size.w, this.size.h);
    this.marks.length = 0;
    if (!this.films.length) return;
    this.stamp("film", this.films, this.states[0].fogOnly, this.size.w, this.size.h);
    this.films.length = 0;
  }

  private bind(s: State) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.fog);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, s.marks);
  }

  draw(look: Look) {
    const { gl, layout } = this;
    const { pane } = layout;
    const { id, at } = this.programs.view;
    const water = this.water!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, water.target);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // A texture cannot be read while it is drawn into, not even by accident.
    gl.activeTexture(gl.TEXTURE0 + WATER_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const drops = look.drops.slice(0, MAX_DROPS).flatMap((d) => [d.x, d.y, d.r, d.tail, d.seed, 0, 0, 0]);
    if (drops.length) this.stamp("water", drops, water.target, water.w, water.h);
    gl.activeTexture(gl.TEXTURE0 + WATER_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, water.texture);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(id);
    this.bind(this.states[0]);
    gl.uniform2f(at("uRes"), this.canvas.width, this.canvas.height);
    gl.uniform2f(at("uWaterTexel"), 1 / water.w, 1 / water.h);
    gl.uniform1f(at("uDpr"), this.dpr);
    gl.uniform4f(at("uPane"), pane.x, pane.y, pane.w, pane.h);
    gl.uniform1f(at("uRadius"), layout.radius);
    gl.uniform1f(at("uSeam"), Math.min(26, Math.min(pane.x, pane.y) * 0.4));
    // In the picture's own pixels, whatever size the browser was given.
    gl.uniformMatrix3fv(at("uOpening"), true, fromUnit(OPENING));
    gl.uniformMatrix3fv(at("uUnit"), true, toUnit(look.frame));
    gl.uniform2f(at("uHubSize"), 2127, (2127 * this.hubSize.h) / this.hubSize.w);
    gl.uniform3f(at("uFace"), look.face.x, look.face.y, look.face.scale);
    gl.uniform1f(at("uFar"), look.far);
    gl.uniform1f(at("uWarm"), look.warm);
    gl.uniform3f(at("uMine"), look.mine.x, look.mine.y, look.mine.on);
    const mist = look.settled;
    gl.uniform4f(at("uSettled"), mist?.x ?? 0, mist?.y ?? 0, mist?.r ?? 1, mist?.wide ?? 0);
    gl.uniform1f(at("uOn"), mist?.on ?? 0);
    const puffs = new Float32Array(MAX_PUFFS * 4);
    look.puffs.slice(0, MAX_PUFFS).forEach((p, i) => puffs.set([p.age, p.length, p.strength, p.seed], i * 4));
    gl.uniform4fv(at("uPuffs[0]"), puffs);
    gl.bindVertexArray(this.full);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    const { gl } = this;
    this.states.forEach((s) => this.drop(s));
    if (this.water) {
      gl.deleteTexture(this.water.texture);
      gl.deleteFramebuffer(this.water.target);
    }
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.buffers.forEach((b) => gl.deleteBuffer(b));
    gl.deleteVertexArray(this.full);
    gl.deleteVertexArray(this.stamps);
    Object.values(this.programs).forEach((p) => gl.deleteProgram(p.id));
  }
}
