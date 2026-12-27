import { COPY, FULL, STAMP_FRAG, STAMP_VERT, STEP, VIEW } from "./shaders";
import type { Pictures } from "./standins";
import { MAX_DROPS, type Blow, type Layout, type Look, type Move, type Side, type Surface } from "./surface";

/** Texels of the glass itself, at most. The picture on top is full size. */
const MAX_TEXELS = 720000;
/** Drying is slow: ten steps a second are enough, and exact in eight bits. */
const DRY_EVERY = 0.1;
const MAX_STAMPS = 1024;

type Program = { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type State = { fog: WebGLTexture; marks: WebGLTexture; both: WebGLFramebuffer; fogOnly: WebGLFramebuffer; marksOnly: WebGLFramebuffer };

const PICTURES = ["hub", "open", "shut", "veiled", "leather", "droplets", "noise"] as const;
type Slot = (typeof PICTURES)[number];
const UNIT: Record<Slot, number> = { hub: 2, open: 3, shut: 4, veiled: 5, leather: 6, droplets: 7, noise: 8 };

export class GlassRenderer implements Surface {
  private gl: WebGL2RenderingContext;
  private programs: Record<"step" | "stamp" | "copy" | "view", Program>;
  private full: WebGLVertexArrayObject;
  private stamps: WebGLVertexArrayObject;
  private stampBuffer: WebGLBuffer;
  private marks: number[] = [];
  private beads: number[] = [];
  private states: State[] = [];
  private textures: WebGLTexture[] = [];
  private buffers: WebGLBuffer[] = [];
  private size = { w: 0, h: 0 };
  private hubSize = { w: 1, h: 1 };
  private layout!: Layout;
  private dpr = 1;
  private deep: boolean;
  private first = true;
  private owed = 0;
  private blows: Partial<Record<Side, Blow>> = {};
  private warmth: Omit<Blow, "side"> | null = null;

  /** Throws when WebGL 2 is not there. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    this.deep = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    this.programs = {
      step: this.program(FULL, STEP),
      stamp: this.program(STAMP_VERT, STAMP_FRAG),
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
    for (const slot of PICTURES) {
      gl.uniform1i(view.at(`u${slot[0].toUpperCase()}${slot.slice(1)}`), UNIT[slot]);
    }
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
      const colour = slot === "hub" || slot === "open" || slot === "shut" || slot === "veiled";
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
    const k = Math.min(dpr, Math.sqrt(texels / (layout.pane.w * layout.pane.h)));
    const w = Math.round(layout.pane.w * k);
    const h = Math.round(layout.pane.h * k);
    if (this.states.length && Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2 && !move) return;
    const old = this.states;
    this.size = { w, h };
    this.states = [this.state(w, h), this.state(w, h)];
    if (!old.length) return;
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
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    old.forEach((s) => this.drop(s));
  }

  blow(b: Blow) {
    this.blows[b.side] = b;
  }

  dry(b: Omit<Blow, "side">) {
    this.warmth = b;
  }

  mark(side: Side, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    this.marks.push(x0, y0, x1, y1, r0, r1, side === "mine" ? 0 : 1, 0);
  }

  bead(x: number, y: number, r: number) {
    this.beads.push(x, y, x, y, r, r, 2, 0);
  }

  private stamp(list: number[], into: WebGLFramebuffer) {
    const { gl } = this;
    if (!list.length) return;
    const p = this.programs.stamp;
    gl.useProgram(p.id);
    gl.uniform2f(p.at("uPane"), this.layout.pane.w, this.layout.pane.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, 0, this.size.w, this.size.h);
    gl.bindVertexArray(this.stamps);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stampBuffer);
    gl.enable(gl.BLEND);
    // The deepest mark wins, so a line never shows its joints.
    gl.blendEquation(gl.MAX);
    for (let i = 0; i < list.length; i += MAX_STAMPS * 8) {
      const part = new Float32Array(list.slice(i, i + MAX_STAMPS * 8));
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, part);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.length / 8);
    }
    gl.disable(gl.BLEND);
    list.length = 0;
  }

  step(dt: number) {
    const { gl } = this;
    this.owed += dt;
    const dry = this.owed >= DRY_EVERY ? this.owed : 0;
    const { mine, hers } = this.blows;
    // The marks of this frame can wait under a finger: nothing to work out.
    if (dry || mine || hers || this.warmth || this.first) {
      const p = this.programs.step;
      gl.useProgram(p.id);
      gl.uniform2f(p.at("uPane"), this.layout.pane.w, this.layout.pane.h);
      gl.uniform1f(p.at("uDry"), dry);
      gl.uniform1f(p.at("uDt"), dt);
      gl.uniform1f(p.at("uFirst"), this.first ? 1 : 0);
      const e = [mine, hers].flatMap((b) => (b ? [b.x, b.y, b.rx, b.ry] : [0, 0, 1, 1]));
      gl.uniform4fv(p.at("uBlow"), e);
      gl.uniform2f(p.at("uRate"), mine?.rate ?? 0, hers?.rate ?? 0);
      gl.uniform2f(p.at("uGentle"), mine?.gentle ? 1 : 0, hers?.gentle ? 1 : 0);
      const w = this.warmth;
      gl.uniform4f(p.at("uWarmAt"), w?.x ?? 0, w?.y ?? 0, w?.rx ?? 1, w?.ry ?? 1);
      gl.uniform1f(p.at("uWarmRate"), w?.rate ?? 0);
      const [from, to] = this.states;
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.both);
      gl.viewport(0, 0, this.size.w, this.size.h);
      this.bind(from);
      gl.bindVertexArray(this.full);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.states = [to, from];
      if (dry) this.owed = 0;
      this.first = false;
      this.blows = {};
      this.warmth = null;
    }
    this.stamp(this.marks, this.states[0].marksOnly);
    this.stamp(this.beads, this.states[0].fogOnly);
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
    const { pane, face } = layout;
    const { id, at } = this.programs.view;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(id);
    this.bind(this.states[0]);
    gl.uniform2f(at("uRes"), this.canvas.width, this.canvas.height);
    gl.uniform2f(at("uTexel"), 1 / this.size.w, 1 / this.size.h);
    gl.uniform1f(at("uDpr"), this.dpr);
    gl.uniform4f(at("uPane"), pane.x, pane.y, pane.w, pane.h);
    gl.uniform1f(at("uRadius"), layout.radius);
    gl.uniform1f(at("uSeam"), Math.min(26, Math.min(pane.x, pane.y) * 0.4));
    // In the picture's own pixels, whatever size the browser was given.
    gl.uniform3f(at("uHubAt"), look.hub.x, look.hub.y, look.hub.scale);
    gl.uniform2f(at("uHubSize"), 2127, (2127 * this.hubSize.h) / this.hubSize.w);
    gl.uniform3f(at("uAt"), look.at.x, look.at.y, look.at.zoom);
    gl.uniform1f(at("uClose"), look.close);
    gl.uniform3f(at("uFace"), face.x, face.y, face.scale);
    gl.uniform2f(at("uShift"), look.shift.x, look.shift.y);
    gl.uniform2f(at("uLean"), look.lean.x, look.lean.y);
    gl.uniform1f(at("uChest"), look.chest);
    gl.uniform1f(at("uLids"), look.lids);
    gl.uniform1f(at("uWarm"), look.warm);
    gl.uniform3f(at("uTip"), look.tip.x, look.tip.y, look.tip.on);
    gl.uniform3f(at("uMine"), look.mine.x, look.mine.y, look.mine.on);
    const n = Math.min(MAX_DROPS, look.drops.length);
    gl.uniform1i(at("uDropCount"), n);
    if (n) gl.uniform4fv(at("uDrops[0]"), look.drops.slice(0, n).flatMap((d) => [d.x, d.y, d.r, d.tail]));
    gl.bindVertexArray(this.full);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    const { gl } = this;
    this.states.forEach((s) => this.drop(s));
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.buffers.forEach((b) => gl.deleteBuffer(b));
    gl.deleteVertexArray(this.full);
    gl.deleteVertexArray(this.stamps);
    Object.values(this.programs).forEach((p) => gl.deleteProgram(p.id));
  }
}
