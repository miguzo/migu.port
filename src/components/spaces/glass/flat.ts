import { GLASS } from "@/components/hub/geometry";
import { HER_LIGHT } from "./shaders";
import { FACE, FACE_CENTRE, TILE, type Pictures } from "./standins";
import { CLOSE_S, DRY_S, HOLD_S, OLD_BREATH, RUN_S, type Blow, type Drop, type Layout, type Look, type Mark, type Move, type Puff, type Surface } from "./surface";

/**
 * The glass without WebGL 2: fog as a small grid of numbers, lines and runs cut
 * out of it with the canvas. The water bends no light here. The breath, the
 * writing, the running and the closing are the same.
 */

const CELL = 6;
/** Full screen drawing in a canvas is slow, and soft suits this one. */
const MAX_DPR = 1.5;
const FADE_EVERY = 0.12;
const PAINT_EVERY = 1 / 30;
const PICTURE_W = 2127;
const PAGE = "#1a1a1b";
const DARK = "#030303";

type Line = { x0: number; y0: number; x1: number; y1: number; r: number; on: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function sheet(w = 1, h = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}
const pen = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!;

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class FlatGlass implements Surface {
  private ctx: CanvasRenderingContext2D;
  private layout!: Layout;
  private dpr = 1;
  private cols = 0;
  private rows = 0;
  private fog = new Float32Array(0);
  private hold = new Float32Array(0);
  private lines: Line[] = [];
  /** Where water ran, in window pixels, and how long ago the last of it was. */
  private runs = sheet();
  private bank = sheet();
  private ran = Infinity;
  /** The grid as a picture, and the finished layer. */
  private small = sheet();
  private layer = sheet();
  private stale = true;
  private frame = sheet();
  private grain: HTMLCanvasElement;
  /** Behind the glass: with the room around her, and only her. */
  private wide: HTMLCanvasElement;
  private only: HTMLCanvasElement;
  private owed = 0;
  private unpainted = 0;
  private blows: Blow[] = [];
  private hand: { x: number; y: number; r: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private art: Pictures, private hub: HTMLImageElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("No canvas");
    this.ctx = ctx;
    this.grain = this.specks();
    this.wide = this.behind(1, 1);
    this.only = this.behind(2, HER_LIGHT ** (1 / 2.2));
  }

  /** The crop, seen through one part of the mask. */
  private behind(part: 1 | 2, light: number) {
    const c = sheet(FACE.w, FACE.h);
    const k = pen(c);
    k.drawImage(this.art.face, 0, 0, FACE.w, FACE.h);
    const image = k.getImageData(0, 0, FACE.w, FACE.h);
    for (let i = 0; i < image.data.length; i += 4) {
      const on = this.art.mask.data[i + part] / 255;
      for (let j = 0; j < 3; j++) image.data[i + j] = Math.min(255, image.data[i + j] * light);
      image.data[i + 3] = 255 * on;
    }
    k.putImageData(image, 0, 0);
    return c;
  }

  /** Droplets as light and dark points, to lie on the fog. */
  private specks() {
    const n = TILE.droplets;
    const c = sheet(n, n);
    const image = pen(c).createImageData(n, n);
    const from = this.art.droplets.data;
    for (let i = 0; i < n * n; i++) {
      const lit = from[i * 4 + 2] / 255;
      const up = from[i * 4 + 1] / 255 - 0.5;
      const v = lit ? 0.5 + up * 0.9 : 0.36;
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = clamp(v, 0, 1) * 255;
      image.data[i * 4 + 3] = 255;
    }
    pen(c).putImageData(image, 0, 0);
    return c;
  }

  private noise(x: number, y: number, c: number) {
    const n = TILE.noise;
    return this.art.noise.data[((Math.floor(y) & (n - 1)) * n + (Math.floor(x) & (n - 1))) * 4 + c] / 255;
  }

  resize(layout: Layout, dpr: number, _texels?: number, move: Move = { x: 0, y: 0, s: 1 }) {
    const old = this.layout as Layout | undefined;
    const { cols, rows, fog, hold } = this;
    this.layout = layout;
    this.dpr = Math.min(dpr, MAX_DPR);
    this.canvas.width = Math.round(layout.w * this.dpr);
    this.canvas.height = Math.round(layout.h * this.dpr);
    this.cols = Math.ceil(layout.pane.w / CELL);
    this.rows = Math.ceil(layout.pane.h / CELL);
    const { x: mx, y: my, s } = move;
    const carry = (from: Float32Array, fresh: (x: number, y: number) => number) =>
      Float32Array.from({ length: this.cols * this.rows }, (_, i) => {
        const x = i % this.cols;
        const y = Math.floor(i / this.cols);
        if (!old) return fresh(x, y);
        const X = Math.floor((x * CELL - mx) / s / CELL);
        const Y = Math.floor((y * CELL - my) / s / CELL);
        return X < 0 || Y < 0 || X >= cols || Y >= rows ? 0 : from[Y * cols + X];
      });
    // Somebody was here before: what is left of a breath.
    const { w, h } = layout.pane;
    const k = Math.min(w, h);
    const at = w > h ? OLD_BREATH.wide : OLD_BREATH.tall;
    const c = { x: w * at.x, y: h * at.y };
    const breath = (x: number, y: number) => 0.6 * (1 - step(0.15, 1.05,
      Math.hypot((x * CELL - c.x) / (k * 0.3), (y * CELL - c.y) / (k * 0.25)) + (this.noise(x * 2.4, y * 2.4, 0) - 0.5) * 0.3));
    this.fog = carry(fog, (x, y) => {
      const d = Math.min(x, y, this.cols - 1 - x, this.rows - 1 - y) * CELL;
      return Math.max(breath(x, y), 0.32 * step(70, -14, d + (this.noise(x * 2.4, y * 2.4, 0) - 0.5) * 84));
    });
    this.hold = carry(hold, (x, y) => (breath(x, y) > 0.01 ? 2 : 0));
    for (const l of this.lines) {
      l.x0 = l.x0 * s + mx;
      l.x1 = l.x1 * s + mx;
      l.y0 = l.y0 * s + my;
      l.y1 = l.y1 * s + my;
      l.r *= s;
    }
    this.small.width = this.cols;
    this.small.height = this.rows;
    this.layer.width = Math.round(w * this.dpr);
    this.layer.height = Math.round(h * this.dpr);
    const before = this.runs;
    this.runs = sheet(this.layer.width, this.layer.height);
    if (old && before.width > 1) {
      const r = pen(this.runs);
      r.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      r.drawImage(before, mx, my, old.pane.w * s, old.pane.h * s);
    }
    this.stale = true;
    this.leather();
  }

  /** The leather does not change, so it is drawn once. */
  private leather() {
    const { w, h, pane, radius } = this.layout;
    const f = this.frame;
    f.width = this.canvas.width;
    f.height = this.canvas.height;
    const c = pen(f);
    c.scale(this.dpr, this.dpr);
    c.fillStyle = "#232426";
    c.fillRect(0, 0, w, h);
    const tile = c.createPattern(this.art.leather, "repeat");
    if (tile) {
      // Only its height counts: grey first, then into the dark.
      c.globalCompositeOperation = "soft-light";
      c.fillStyle = tile;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "color";
      c.fillStyle = "#26282b";
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "source-over";
    }
    const seam = Math.min(26, Math.min(pane.x, pane.y) * 0.4);
    const around = (d: number) => rounded(c, pane.x - d, pane.y - d, pane.w + 2 * d, pane.h + 2 * d, radius + d);
    c.save();
    around(3);
    c.shadowColor = "rgba(150,178,196,.42)";
    c.shadowBlur = 40 * this.dpr;
    c.fill();
    c.restore();
    around(seam);
    c.strokeStyle = "rgba(0,0,0,.45)";
    c.lineWidth = 6;
    c.stroke();
    c.setLineDash([4.6, 3.8]);
    c.strokeStyle = "rgba(150,144,138,.75)";
    c.lineWidth = 1.7;
    c.stroke();
    c.setLineDash([]);
    around(4);
    c.strokeStyle = "rgba(0,0,0,.6)";
    c.lineWidth = 5;
    c.stroke();
    const top = c.createLinearGradient(0, 0, 0, h);
    top.addColorStop(0, "rgba(0,0,0,0)");
    top.addColorStop(1, "rgba(0,0,0,.35)");
    c.fillStyle = top;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = "destination-out";
    around(0);
    c.fillStyle = "#000";
    c.fill();
  }

  blow(b: Blow) { this.blows.push(b); }

  keep(x: number, y: number, r: number) { this.hand = { x, y, r }; }

  mark(by: Mark, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, full = 1) {
    this.stale = true;
    if (by === "finger") {
      this.lines.push({ x0, y0, x1, y1, r: (r0 + r1) / 2, on: 1 });
      return;
    }
    this.ran = 0;
    const c = pen(this.runs);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalCompositeOperation = "source-over";
    c.lineCap = "round";
    c.strokeStyle = "#000";
    c.lineWidth = r0 + r1;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1 + 0.01);
    // Short pieces lie over each other: each gives only its part.
    c.globalAlpha = 1 - (1 - Math.min(full, 0.999)) ** Math.min(1, Math.hypot(x1 - x0, y1 - y0) / (r0 + r1));
    c.stroke();
    c.globalAlpha = 1;
  }

  /** Every cell in an ellipse with a ragged edge. */
  private inside(b: Blow, each: (i: number, k: number) => void) {
    const { cols, rows } = this;
    const x1 = Math.min(cols - 1, Math.ceil((b.x + b.rx * 1.2) / CELL));
    const y1 = Math.min(rows - 1, Math.ceil((b.y + b.ry * 1.2) / CELL));
    for (let y = Math.max(0, Math.floor((b.y - b.ry * 1.2) / CELL)); y <= y1; y++) {
      for (let x = Math.max(0, Math.floor((b.x - b.rx * 1.2) / CELL)); x <= x1; x++) {
        const d = Math.hypot((x * CELL - b.x) / b.rx, (y * CELL - b.y) / b.ry)
          + (this.noise(x * 2.4, y * 2.4, 0) - 0.5) * 0.24 + (this.noise(x * 2.4, y * 2.4, 1) - 0.5) * 0.14;
        if (d < 1.1) each(y * cols + x, 1 - step(0.3, 1.1, d));
      }
    }
  }

  private fade(k: number) {
    const c = pen(this.runs);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "destination-out";
    c.globalAlpha = clamp(k, 0, 1);
    c.fillRect(0, 0, this.runs.width, this.runs.height);
    c.globalAlpha = 1;
  }

  step(dt: number) {
    for (const b of this.blows) {
      this.inside(b, (i, k) => {
        this.fog[i] = Math.max(this.fog[i], Math.min(k, this.fog[i] + b.rate * dt));
        this.hold[i] = Math.max(this.hold[i], Math.min(1, k * 4));
      });
      // A new breath covers what was there.
      if (!b.gentle) for (const l of this.lines) if (Math.hypot((l.x0 - b.x) / b.rx, (l.y0 - b.y) / b.ry) < 0.85) l.on -= b.rate * dt * 0.8;
      this.stale = true;
    }
    this.blows = [];
    this.owed += dt;
    this.unpainted += dt;
    if (this.owed < FADE_EVERY) return;
    const { cols, rows, owed, fog, hold, hand } = this;
    if (hand) {
      this.inside({ x: hand.x, y: hand.y, rx: hand.r, ry: hand.r, rate: 0 }, (i, k) => { if (fog[i] > 0.12) hold[i] = Math.max(hold[i], Math.min(1, k * 1.4)); });
      this.hand = null;
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      hold[i] = Math.max(0, hold[i] - owed / HOLD_S);
      if (!fog[i]) continue;
      // In patches, the way a window dries.
      const patch = 0.35 + 1.3 * this.noise(x * 4.5, y * 4.5, 1);
      fog[i] = Math.max(0, fog[i] - (owed * patch * (1 - step(0, 0.8, hold[i]))) / DRY_S);
    }
    for (const l of this.lines) l.on -= owed / CLOSE_S;
    this.lines = this.lines.filter((l) => l.on > 0.02);
    const before = this.ran;
    this.ran += owed;
    if (this.ran > RUN_S * 0.6) this.fade(this.ran > RUN_S && before <= RUN_S ? 1 : (owed * 2.5) / RUN_S);
    this.stale = true;
    this.owed = 0;
  }

  /** Fog, minus the lines and the runs, in the light of the room. */
  private paint() {
    this.stale = false;
    this.unpainted = 0;
    const { pane } = this.layout;
    const s = pen(this.small);
    const image = s.createImageData(this.cols, this.rows);
    for (let i = 0; i < this.fog.length; i++) image.data[i * 4 + 3] = 255 * Math.max(0.05, step(0.03, 0.88, this.fog[i]) * 0.93);
    s.putImageData(image, 0, 0);
    const c = pen(this.layer);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "copy";
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(this.small, 0, 0, this.layer.width, this.layer.height);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalCompositeOperation = "source-in";
    const light = c.createLinearGradient(0, 0, pane.w * 0.45, pane.h);
    light.addColorStop(0, "rgb(126,131,132)");
    light.addColorStop(1, "rgb(104,108,109)");
    c.fillStyle = light;
    c.fillRect(0, 0, pane.w, pane.h);
    const grain = c.createPattern(this.grain, "repeat");
    if (grain) {
      c.globalCompositeOperation = "source-atop";
      c.globalAlpha = 0.16;
      c.fillStyle = grain;
      c.fillRect(0, 0, pane.w, pane.h);
    }
    c.lineCap = "round";
    const lines = (wider: number, k: number) => {
      for (const l of this.lines) {
        const open = step(0.04, 0.6, l.on);
        c.globalAlpha = open * k;
        c.lineWidth = Math.max(0.5, l.r * 2 * (0.62 + 0.38 * open) + wider);
        c.beginPath();
        c.moveTo(l.x0, l.y0);
        // A point still has to leave a round mark.
        c.lineTo(l.x1 + (l.x0 === l.x1 && l.y0 === l.y1 ? 0.01 : 0), l.y1);
        c.stroke();
      }
    };
    c.globalCompositeOperation = "source-atop";
    c.strokeStyle = "rgb(150,156,158)";
    lines(2.4, 0.5);
    c.globalCompositeOperation = "destination-out";
    c.strokeStyle = "#000";
    lines(0, 0.95);
    c.globalAlpha = 1;
    c.drawImage(this.runs, 0, 0, pane.w, pane.h);
    // Clear water: a little light in it, one dark bank, one thin bright one.
    c.globalCompositeOperation = "source-over";
    c.drawImage(this.edge("rgba(120,130,133,.13)", 0), 0, 0, pane.w, pane.h);
    c.drawImage(this.edge("rgba(0,0,0,.5)", 1.6), 0, 0, pane.w, pane.h);
    c.drawImage(this.edge("rgba(172,181,183,.6)", -1.1), 0, 0, pane.w, pane.h);
  }

  /** The runs in one colour. With `off`, only the bank that far from the middle. */
  private edge(colour: string, off: number) {
    const b = this.bank;
    if (b.width !== this.runs.width || b.height !== this.runs.height) {
      b.width = this.runs.width;
      b.height = this.runs.height;
    }
    const c = pen(b);
    c.globalCompositeOperation = "copy";
    c.drawImage(this.runs, 0, 0);
    c.globalCompositeOperation = "source-in";
    c.fillStyle = colour;
    c.fillRect(0, 0, b.width, b.height);
    if (off) {
      c.globalCompositeOperation = "destination-out";
      c.drawImage(this.runs, off * this.dpr, off * 0.4 * this.dpr);
    }
    return b;
  }

  private water(c: CanvasRenderingContext2D, d: Drop, ox: number, oy: number) {
    const x = ox + d.x;
    const y = oy + d.y;
    const { r, tail } = d;
    if (r < 1.1) {
      c.fillStyle = "rgba(172,180,182,.55)";
      c.fillRect(x - r * 0.6, y, r * 1.2, r * 0.8);
      return;
    }
    const top = y - r * (1 + tail);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI);
    c.bezierCurveTo(x - r, y - r * (0.7 + 0.5 * tail), x - r * 0.5, top, x, top);
    c.bezierCurveTo(x + r * 0.5, top, x + r, y - r * (0.7 + 0.5 * tail), x + r, y);
    c.closePath();
    const g = c.createLinearGradient(0, top, 0, y + r);
    g.addColorStop(0, "rgba(16,18,19,.9)");
    g.addColorStop(0.62, "rgba(34,38,40,.9)");
    g.addColorStop(1, "rgba(158,166,168,.95)");
    c.fillStyle = g;
    c.fill();
  }

  private point(c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, on: number) {
    if (on < 0.01 || r <= 0) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${colour},${(0.62 * on).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(${colour},${(0.24 * on).toFixed(3)})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  private smoke(c: CanvasRenderingContext2D, look: Look, p: Puff) {
    const { x, y, scale } = look.face;
    // As in the shader: a hand away from her lips, beside her face, then up.
    const side = p.seed < 0.68 ? 1 : -1;
    const start = Math.max(0, p.age - p.length);
    for (let i = 0; i < 7; i++) {
      const a = start + ((p.age - start) * i) / 6;
      const loose = Math.min(1, 0.3 + a * 0.3) * 26;
      const px = 1303 + side * (70 + 58 * (1 - Math.exp(-a * 0.5)) + 7 * a) + (this.noise(i * 31 + p.seed * 900, a * 9, 1) - 0.5) * loose;
      const py = 716 - (10 * a * a) / (1 + 0.55 * a) + (this.noise(a * 9, i * 31 + p.seed * 900, 1) - 0.5) * loose;
      const r = Math.min(10 + 15 * Math.sqrt(a) + 4 * a, Math.max(10, Math.abs(px - 1303) - 34));
      const on = p.strength * 0.14 * step(0.1, 1, p.age) * step(0, 0.3, look.far) * (9 / (9 + a * 7)) * (1 - step(3.2, 6.3, p.age));
      this.point(c, x + (px - FACE_CENTRE.x) * scale, y + (py - FACE_CENTRE.y) * scale, r * scale, "96,101,104", on);
    }
  }

  private her(c: CanvasRenderingContext2D, look: Look) {
    const { x, y, scale: s } = look.face;
    const place = [x + (FACE.x - FACE_CENTRE.x) * s, y + (FACE.y - FACE_CENTRE.y) * s, FACE.w * s, FACE.h * s] as const;
    const alone = step(0.02, 0.45, look.far);
    c.imageSmoothingQuality = "high";
    const base = c.globalAlpha;
    if (alone < 1) {
      c.globalAlpha = base * (1 - alone);
      c.drawImage(this.wide, ...place);
    }
    c.globalAlpha = base * alone;
    c.drawImage(this.only, ...place);
    c.globalAlpha = base;
    for (const p of look.puffs) this.smoke(c, look, p);
  }

  draw(look: Look) {
    const c = this.ctx;
    const { w, h, pane, radius } = this.layout;
    const { dpr } = this;
    const close = step(0.6, 0.95, look.far);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1;
    if (close < 1) {
      const k = look.hub.scale;
      c.fillStyle = PAGE;
      c.fillRect(0, 0, w, h);
      c.drawImage(this.hub, look.hub.x, look.hub.y, PICTURE_W * k, ((PICTURE_W * this.hub.naturalHeight) / this.hub.naturalWidth) * k);
      if (look.far > 0) {
        // The picture is a sheet with a hole in it, and she is further away.
        c.save();
        c.beginPath();
        for (const [x, y] of GLASS) c.lineTo(look.hub.x + x * k, look.hub.y + y * k);
        c.closePath();
        c.clip();
        c.globalAlpha = step(0, 0.05, look.far);
        c.fillStyle = DARK;
        c.fillRect(0, 0, w, h);
        this.her(c, look);
        c.restore();
      }
    }
    if (close <= 0) return;
    if (this.stale && this.unpainted >= PAINT_EVERY) this.paint();
    const z = look.at.zoom;
    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h / 2;
    const glass = () => c.setTransform(dpr * z, 0, 0, dpr * z, dpr * (look.at.x - cx * z), dpr * (look.at.y - cy * z));
    c.save();
    glass();
    rounded(c, pane.x, pane.y, pane.w, pane.h, radius);
    c.clip();
    c.globalAlpha = close;
    c.fillStyle = DARK;
    c.fillRect(pane.x, pane.y, pane.w, pane.h);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.her(c, look);
    glass();
    c.drawImage(this.layer, pane.x, pane.y, pane.w, pane.h);
    for (const d of look.drops) this.water(c, d, pane.x, pane.y);
    this.point(c, pane.x + look.mine.x, pane.y + look.mine.y, this.layout.finger * 2.6, "150,146,142", look.mine.on * 0.6);
    c.restore();
    glass();
    c.globalAlpha = close;
    c.drawImage(this.frame, 0, 0, w, h);
    if (look.warm > 0.01) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = look.warm * 0.4;
      c.drawImage(this.frame, 0, 0, w, h);
      c.globalCompositeOperation = "source-over";
    }
    c.globalAlpha = 1;
  }

  dispose() {
    for (const c of [this.small, this.layer, this.runs, this.bank, this.frame, this.grain, this.wide, this.only]) c.width = c.height = 0;
  }
}
