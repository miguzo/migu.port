import { FACE, FACE_CENTRE, TILE, type Pictures } from "./standins";
import { FOG_S, type Blow, type Layout, type Look, type Move, type Side, type Surface } from "./surface";

/**
 * The glass without WebGL 2: fog as a small grid of numbers, lines cut out of it
 * with the canvas. No lenses, no light in the water. The breath, the writing and
 * her answer are all here.
 */

const CELL = 6;
/** Full screen drawing in a canvas is slow, and soft suits this one. */
const MAX_DPR = 1.5;
const FADE_EVERY = 0.12;
const PICTURE_W = 2127;
const PAGE = "#1a1a1b";

type Line = { x0: number; y0: number; x1: number; y1: number; r: number; on: number };
type Bead = { x: number; y: number; r: number; on: number };
type Half = {
  fog: Float32Array;
  lines: Line[];
  /** The grid as a picture, and the finished layer in window pixels. */
  small: HTMLCanvasElement;
  layer: HTMLCanvasElement;
  stale: boolean;
};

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
  private mine: Half;
  private hers: Half;
  private beads: Bead[] = [];
  private frame = sheet();
  private grain: HTMLCanvasElement;
  private owed = 0;
  private blows: Blow[] = [];
  private warmth: Omit<Blow, "side"> | null = null;

  constructor(private canvas: HTMLCanvasElement, private art: Pictures, private hub: HTMLImageElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("No canvas");
    this.ctx = ctx;
    const half = (): Half => ({ fog: new Float32Array(0), lines: [], small: sheet(), layer: sheet(), stale: true });
    this.mine = half();
    this.hers = half();
    this.grain = this.specks();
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
      const v = lit ? 0.5 - up * 0.9 : 0.36;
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
    const { cols, rows } = this;
    this.layout = layout;
    this.dpr = Math.min(dpr, MAX_DPR);
    this.canvas.width = Math.round(layout.w * this.dpr);
    this.canvas.height = Math.round(layout.h * this.dpr);
    this.cols = Math.ceil(layout.pane.w / CELL);
    this.rows = Math.ceil(layout.pane.h / CELL);
    const { x: mx, y: my, s } = move;
    const go = (l: { x: number; y: number }) => { l.x = l.x * s + mx; l.y = l.y * s + my; };
    for (const half of [this.mine, this.hers]) {
      const from = half.fog;
      half.fog = Float32Array.from({ length: this.cols * this.rows }, (_, i) => {
        const x = i % this.cols;
        const y = Math.floor(i / this.cols);
        if (old) {
          const X = Math.floor((x * CELL - mx) / s / CELL);
          const Y = Math.floor((y * CELL - my) / s / CELL);
          return X < 0 || Y < 0 || X >= cols || Y >= rows ? 0 : from[Y * cols + X];
        }
        if (half === this.hers) return 0;
        const d = Math.min(x, y, this.cols - 1 - x, this.rows - 1 - y) * CELL;
        return 0.72 * step(92, -14, d + (this.noise(x * 2.4, y * 2.4, 0) - 0.5) * 84);
      });
      for (const l of half.lines) {
        l.x0 = l.x0 * s + mx;
        l.x1 = l.x1 * s + mx;
        l.y0 = l.y0 * s + my;
        l.y1 = l.y1 * s + my;
        l.r *= s;
      }
      half.small.width = this.cols;
      half.small.height = this.rows;
      half.layer.width = Math.round(layout.pane.w * this.dpr);
      half.layer.height = Math.round(layout.pane.h * this.dpr);
      half.stale = true;
    }
    this.beads.forEach(go);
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
  dry(b: Omit<Blow, "side">) { this.warmth = b; }

  mark(side: Side, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    const half = side === "mine" ? this.mine : this.hers;
    half.lines.push({ x0, y0, x1, y1, r: (r0 + r1) / 2, on: 1 });
    half.stale = true;
  }

  bead(x: number, y: number, r: number) { this.beads.push({ x, y, r, on: 1 }); }

  /** Every cell in an ellipse with a ragged edge. */
  private inside(b: Omit<Blow, "side">, shift: number, each: (i: number, k: number) => void) {
    const { cols, rows } = this;
    const x1 = Math.min(cols - 1, Math.ceil((b.x + b.rx * 1.2) / CELL));
    const y1 = Math.min(rows - 1, Math.ceil((b.y + b.ry * 1.2) / CELL));
    for (let y = Math.max(0, Math.floor((b.y - b.ry * 1.2) / CELL)); y <= y1; y++) {
      for (let x = Math.max(0, Math.floor((b.x - b.rx * 1.2) / CELL)); x <= x1; x++) {
        const d = Math.hypot((x * CELL - b.x) / b.rx, (y * CELL - b.y) / b.ry)
          + (this.noise(x * 2.4 + shift, y * 2.4, 0) - 0.5) * 0.36 + (this.noise(x * 2.4, y * 2.4 + shift, 1) - 0.5) * 0.22;
        if (d < 1.12) each(y * cols + x, 1 - step(0.18, 1.12, d));
      }
    }
  }

  private static within(b: Omit<Blow, "side">, l: { x0: number; y0: number }) {
    return Math.hypot((l.x0 - b.x) / b.rx, (l.y0 - b.y) / b.ry) < 0.85;
  }

  step(dt: number) {
    for (const b of this.blows) {
      const half = b.side === "mine" ? this.mine : this.hers;
      this.inside(b, b.side === "mine" ? 0 : 40, (i, k) => { half.fog[i] = Math.max(half.fog[i], Math.min(k, half.fog[i] + b.rate * dt)); });
      if (!b.gentle) for (const l of half.lines) if (FlatGlass.within(b, l)) l.on -= b.rate * dt * 1.1;
      half.stale = true;
    }
    this.blows = [];
    const warm = this.warmth;
    if (warm) {
      const { mine } = this;
      this.inside(warm, 0, (i, k) => { mine.fog[i] = Math.max(0, mine.fog[i] - warm.rate * dt * Math.min(1, k * 3)); });
      for (const l of mine.lines) if (FlatGlass.within(warm, l)) l.on -= warm.rate * dt;
      for (const b of this.beads) if (FlatGlass.within(warm, { x0: b.x, y0: b.y })) b.on -= warm.rate * dt;
      mine.stale = true;
      this.warmth = null;
    }
    this.owed += dt;
    if (this.owed < FADE_EVERY) return;
    const { cols, rows, owed } = this;
    for (const half of [this.mine, this.hers]) {
      const { fog } = half;
      const long = half === this.mine ? FOG_S : FOG_S * 1.25;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (!fog[i]) continue;
        // The middle lasts, the edges go.
        const near = (fog[y * cols + Math.max(0, x - 3)] + fog[y * cols + Math.min(cols - 1, x + 3)]
          + fog[Math.max(0, y - 3) * cols + x] + fog[Math.min(rows - 1, y + 3) * cols + x]) / 4;
        fog[i] = Math.max(0, fog[i] - (owed * (0.72 + 0.85 * (1 - Math.min(1, near * 1.15)))) / long);
      }
      for (const l of half.lines) l.on -= owed * 0.022;
      half.lines = half.lines.filter((l) => l.on > 0.04);
      half.stale = true;
    }
    for (const b of this.beads) b.on -= owed * 0.02;
    this.beads = this.beads.filter((b) => b.on > 0.05);
    this.owed = 0;
  }

  /** Fog, minus the lines, in the light of her face. */
  private paint(half: Half, near: string, far: string) {
    half.stale = false;
    const { pane, face } = this.layout;
    const hers = half === this.hers;
    const s = pen(half.small);
    const image = s.createImageData(this.cols, this.rows);
    for (let i = 0; i < half.fog.length; i++) {
      const haze = hers ? 0 : 0.06;
      image.data[i * 4 + 3] = 255 * Math.max(haze, step(0.02, 0.85, half.fog[i]) * (hers ? 0.84 : 0.92));
    }
    s.putImageData(image, 0, 0);
    const c = pen(half.layer);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "copy";
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(half.small, 0, 0, half.layer.width, half.layer.height);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalCompositeOperation = "source-in";
    const light = c.createRadialGradient(face.x - pane.x, face.y - pane.y, 0, face.x - pane.x, face.y - pane.y, face.scale * 250);
    light.addColorStop(0, near);
    light.addColorStop(1, far);
    c.fillStyle = light;
    c.fillRect(0, 0, pane.w, pane.h);
    const grain = c.createPattern(this.grain, "repeat");
    if (grain) {
      c.globalCompositeOperation = "source-atop";
      c.globalAlpha = hers ? 0.05 : 0.13;
      c.fillStyle = grain;
      c.fillRect(0, 0, pane.w, pane.h);
    }
    c.lineCap = "round";
    const lines = (wider: number, k: number) => {
      for (const l of half.lines) {
        c.globalAlpha = clamp(l.on * 2.2, 0, 1) * k;
        c.lineWidth = Math.max(0.5, l.r * 2 + wider);
        c.beginPath();
        c.moveTo(l.x0, l.y0);
        // A point still has to leave a round mark.
        c.lineTo(l.x1 + (l.x0 === l.x1 && l.y0 === l.y1 ? 0.01 : 0), l.y1);
        c.stroke();
      }
    };
    if (!hers) {
      // The water a finger pushes aside.
      c.globalCompositeOperation = "source-atop";
      c.strokeStyle = "rgb(158,170,178)";
      lines(2.6, 0.5);
    }
    c.globalCompositeOperation = "destination-out";
    c.strokeStyle = "#000";
    if (hers) lines(3, 0.4);
    lines(hers ? -2 : 0, 0.96);
    c.globalAlpha = 1;
  }

  private water(c: CanvasRenderingContext2D, x: number, y: number, r: number, tail: number, on: number) {
    c.globalAlpha = on;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI);
    c.quadraticCurveTo(x - r, y - r * (0.7 + tail * 0.4), x, y - r * (1 + tail * 1.2));
    c.quadraticCurveTo(x + r, y - r * (0.7 + tail * 0.4), x + r, y);
    c.closePath();
    const g = c.createLinearGradient(0, y - r * (1 + tail), 0, y + r);
    g.addColorStop(0, "rgba(10,13,16,.85)");
    g.addColorStop(0.6, "rgba(52,60,66,.8)");
    g.addColorStop(1, "rgba(176,188,196,.85)");
    c.fillStyle = g;
    c.fill();
    c.globalAlpha = 1;
  }

  private point(c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, on: number) {
    if (on < 0.01) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${colour},${(0.62 * on).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(${colour},${(0.24 * on).toFixed(3)})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  draw(look: Look) {
    const c = this.ctx;
    const { w, h, pane, radius, face } = this.layout;
    const { dpr } = this;
    if (look.close > 0) {
      if (this.mine.stale) this.paint(this.mine, "rgb(108,115,119)", "rgb(58,62,65)");
      if (this.hers.stale) this.paint(this.hers, "rgb(92,107,118)", "rgb(44,52,59)");
      const z = look.at.zoom;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#1c1d1f";
      c.fillRect(0, 0, w, h);
      c.setTransform(dpr * z, 0, 0, dpr * z, dpr * (look.at.x - face.x * z), dpr * (look.at.y - face.y * z));
      c.save();
      rounded(c, pane.x, pane.y, pane.w, pane.h, radius);
      c.clip();
      c.fillStyle = "#050506";
      c.fillRect(pane.x, pane.y, pane.w, pane.h);
      const s = face.scale;
      const fx = face.x + look.lean.x + look.shift.x - (FACE_CENTRE.x - FACE.x) * s;
      const fy = face.y + look.lean.y + look.shift.y - (FACE_CENTRE.y - FACE.y) * s;
      const fw = FACE.w * s;
      const fh = FACE.h * s;
      c.imageSmoothingQuality = "high";
      c.globalAlpha = 0.8;
      c.drawImage(this.art.open, fx, fy, fw, fh);
      if (look.lids > 0) {
        c.save();
        c.beginPath();
        c.rect(fx, fy, fw, (577 - FACE.y + 38 * look.lids) * s);
        c.clip();
        c.globalAlpha = 1;
        c.fillStyle = "#050506";
        c.fillRect(fx, fy, fw, fh);
        c.globalAlpha = 0.8;
        c.drawImage(this.art.shut, fx, fy, fw, fh);
        c.restore();
      }
      c.globalAlpha = 0.24;
      c.drawImage(this.art.veiled, fx, fy, fw, fh);
      c.globalAlpha = 1;
      c.drawImage(this.hers.layer, pane.x - look.shift.x * 0.6, pane.y - look.shift.y * 0.6, pane.w, pane.h);
      this.point(c, pane.x + look.tip.x, pane.y + look.tip.y + 3, this.layout.finger * 2.6, "176,178,180", look.tip.on);
      c.drawImage(this.mine.layer, pane.x, pane.y, pane.w, pane.h);
      for (const b of this.beads) this.water(c, pane.x + b.x, pane.y + b.y, b.r, 0, clamp(b.on * 2, 0, 1));
      for (const d of look.drops) this.water(c, pane.x + d.x, pane.y + d.y, d.r, d.tail, 1);
      this.point(c, pane.x + look.mine.x, pane.y + look.mine.y, this.layout.finger * 2.6, "150,146,142", look.mine.on * 0.8);
      c.restore();
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const drawFrame = () => c.drawImage(this.frame, look.at.x - face.x * z, look.at.y - face.y * z, w * z, h * z);
      drawFrame();
      if (look.warm > 0.01) {
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = look.warm * 0.4;
        drawFrame();
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = 1;
      }
    }
    if (look.close < 1) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.globalAlpha = 1 - look.close;
      c.fillStyle = PAGE;
      c.fillRect(0, 0, w, h);
      const k = look.hub.scale;
      c.drawImage(this.hub, look.hub.x, look.hub.y, PICTURE_W * k, ((PICTURE_W * this.hub.naturalHeight) / this.hub.naturalWidth) * k);
      c.globalAlpha = 1;
    }
  }

  dispose() {
    for (const c of [this.mine.small, this.mine.layer, this.hers.small, this.hers.layer, this.frame, this.grain]) c.width = c.height = 0;
  }
}
