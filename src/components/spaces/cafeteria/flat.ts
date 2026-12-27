/**
 * The same visit without WebGL, on a plain canvas. The round picture is laid
 * on a cylinder once, then drawn in upright strips. Simpler paper, and glare
 * that is only a pale layer.
 */
import { FLAP, PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import { TEAR, type Point } from "./hole";
import { sheet } from "./pictures";
import { EDGE, ROUND, SLIT } from "./plan";
import { behind, type Look, type Slot } from "./renderer";

const STRIP = 6;
const bend = (v: number) => Math.max(0, v) ** (1 / 2.2);

/** The tear, cut in as many steps as the frame, starting from its top. */
function tearOutline(n: number): Point[] {
  const at: number[] = [0];
  FLAP.forEach((p, i) => {
    const q = FLAP[(i + 1) % FLAP.length];
    at.push(at[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  let k = 0;
  return Array.from({ length: n }, (_, i) => {
    const want = (i / n) * at[FLAP.length];
    while (at[k + 1] < want) k++;
    const t = (want - at[k]) / (at[k + 1] - at[k] || 1);
    const p = FLAP[k];
    const q = FLAP[(k + 1) % FLAP.length];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as const;
  });
}

/** Lines of equal height become straight: rows are moved, columns stay. */
function unroll(image: HTMLImageElement) {
  const w = Math.min(4096, image.naturalWidth);
  const h = Math.round((w * Math.tan(ROUND.pitch)) / ROUND.yaw);
  const c = sheet(w, h);
  const ctx = c.getContext("2d", { alpha: false });
  if (!ctx) return c;
  for (let y = 0; y < h; y++) {
    const e = Math.atan((1 - (2 * (y + 0.5)) / h) * Math.tan(ROUND.pitch));
    const from = (0.5 - (0.5 * e) / ROUND.pitch) * image.naturalHeight;
    ctx.drawImage(image, 0, Math.max(0, from - 0.5), image.naturalWidth, 1, 0, y, w, 1);
  }
  return c;
}

export class FlatRenderer {
  private ctx: CanvasRenderingContext2D;
  private view: CanvasImageSource | null = null;
  private moving: HTMLVideoElement | null = null;
  private round: HTMLCanvasElement | null = null;
  private lit: HTMLCanvasElement | null = null;
  private dark: HTMLCanvasElement | null = null;
  private slit: HTMLImageElement | null = null;
  private wall: HTMLImageElement | null = null;
  private frame: Point[] = [];
  private tear: Point[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("No canvas");
    this.ctx = ctx;
  }

  picture(unit: Slot, image: HTMLImageElement) {
    if (unit === "uView") this.view = image;
    else if (unit === "uSlit") this.slit = image;
    else if (unit === "uPane") this.lit = unroll(image);
    else if (unit === "uDark") this.dark = unroll(image);
    else this.round = unroll(image);
  }
  film(video: HTMLVideoElement) { this.moving = video; }
  hub(image: HTMLImageElement) { this.wall = image; }

  outline(points: Point[]) {
    // Both start at the top and go the same way round.
    const top = Math.round(points.length * 0.75);
    this.frame = [...points.slice(top), ...points.slice(0, top)];
    this.tear = tearOutline(points.length);
  }

  draw(look: Look, width: number, height: number, screen: number) {
    const { ctx, canvas } = this;
    const { way } = look;
    const dpr = Math.min(screen, 1.5);
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#19191b";
    ctx.fillRect(0, 0, width, height);
    if (this.wall && way.close < 1) {
      ctx.drawImage(this.wall, way.x - TEAR.x * way.k, way.y - TEAR.y * way.k, PICTURE_W * way.k, PICTURE_H * way.k);
    }

    const hole = new Path2D();
    if (look.sides && way.open === 1) this.between(hole, look, width, height);
    else this.frame.forEach(([ax, ay], i) => {
      const fx = width / 2 + (ax - width / 2) * look.away;
      const fy = height / 2 + (ay - height / 2) * look.away;
      const [tx, ty] = this.tear[i];
      // Shut, it is a line along the middle of the strip.
      const middle = TEAR.x + (ty - TEAR.y) * 0.17;
      let x = way.x + (middle + (tx - middle) * Math.max(0, 1 - way.shut / 27) - TEAR.x) * way.k;
      let y = way.y + (ty - TEAR.y) * way.k;
      x += (fx - x) * way.open;
      y += (fy - y) * way.open;
      const g = 20 * look.press.amount * Math.exp(-((x - look.press.x) ** 2 + (y - look.press.y) ** 2) / 14400);
      const l = Math.hypot(x - way.x, y - way.y) || 1;
      hole.lineTo(x + ((x - way.x) / l) * g, y + ((y - way.y) / l) * g);
    });
    hole.closePath();

    ctx.save();
    ctx.clip(hole);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    this.room(look, width);
    // One layer for the eyes that adapt, one for the lids.
    ctx.globalAlpha = 0.82 * look.glare * look.seen;
    ctx.fillStyle = "rgb(232 234 234)";
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1 - look.lids;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    if (way.close > 0 && (look.paper > 0 || look.sides)) this.paper(hole, look, width, height);
  }

  private room(look: Look, width: number) {
    const { ctx } = this;
    const { frame: f, way, focal: k, blend } = look;
    ctx.globalAlpha = 1;
    if (this.slit && look.seen < 1) {
      const w = SLIT.w * way.k;
      const h = SLIT.h * way.k;
      ctx.drawImage(this.slit, way.x - w / 2, way.y - h / 2, w, h);
      if (look.off) {
        ctx.globalAlpha = 0.93;
        ctx.fillStyle = "#020303";
        ctx.fillRect(way.x - w / 2, way.y - h / 2, w, h);
        ctx.globalAlpha = 1;
      }
    }
    // Each lies over the one before, so that together they stay opaque.
    let under = 1 - look.seen;
    const over = (weight: number) => {
      const a = weight * look.seen;
      under += a;
      ctx.globalAlpha = a > 0 ? a / under : 0;
      return a > 0;
    };
    const flat = (image: CanvasImageSource) =>
      ctx.drawImage(
        image, way.x - (f.hx + look.up.x) * k, way.y - (f.hy - look.up.y) * k, 2 * f.hx * k, 2 * f.hy * k
      );
    if (over(blend[0]) && this.view) flat(this.view);
    if (over(blend[1]) && this.moving) flat(this.moving);
    if (!over(blend[2])) return;
    const { pane, lamps, eyes } = look;
    const whole = ctx.globalAlpha;
    if (pane.at < 1) this.around(this.round, look, look, width);
    if (pane.at <= 0) return;
    // The lamps lie over the dark, and the dark over nothing at all.
    ctx.globalAlpha = whole * pane.at;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, ctx.canvas.height);
    ctx.globalAlpha = whole * pane.at * eyes ** 1.6;
    if (lamps < 1 && eyes > 0) this.around(this.dark, look, pane, width);
    ctx.globalAlpha = whole * pane.at * Math.sqrt(lamps);
    if (lamps > 0) this.around(this.lit, look, pane, width);
  }

  private around(round: HTMLCanvasElement | null, look: Look, turn: { yaw: number; pitch: number }, width: number) {
    if (!round) return;
    const { ctx } = this;
    const { way, focal: k } = look;
    const { width: w, height: h } = round;
    const top = way.y + Math.tan(turn.pitch) * k;
    for (let x = 0; x < width; x += STRIP) {
      const at = (v: number) => Math.atan((v - way.x) / k);
      const from = (0.5 + (0.5 * (at(x) + turn.yaw)) / ROUND.yaw) * w;
      const wide = (0.5 * (at(x + STRIP) - at(x)) * w) / ROUND.yaw;
      if (from < 0 || from + wide > w) continue;
      const tall = (k * Math.tan(ROUND.pitch)) / Math.cos(at(x + STRIP / 2));
      ctx.drawImage(round, from, 0, wide, h, x, top - tall, STRIP + 0.5, 2 * tall);
    }
  }

  /** From the table: what is left between the paper on either side. */
  private between(hole: Path2D, look: Look, width: number, height: number) {
    const edge = (s: number) => {
      const a = s * EDGE - look.yaw;
      if (Math.abs(a) > 1.45) return s * width * 2;
      return width / 2 + Math.tan(a) * look.focal;
    };
    const n = 40;
    const line = (s: number, up: boolean) => {
      const x = edge(s);
      for (let i = 0; i <= n; i++) {
        const j = up ? n - i : i;
        const rough = 13 * Math.sin(j * 2.1 + s) + 9 * Math.sin(j * 5.3) + 5 * Math.sin(j * 11.9 + s);
        hole.lineTo(x + rough, -20 + (j / n) * (height + 40));
      }
    };
    line(1, false);
    line(-1, true);
  }

  private paper(hole: Path2D, look: Look, width: number, height: number) {
    const { ctx } = this;
    const { way } = look;
    const near = (way.k / way.near) * (look.sides ? 1 : look.away);
    const light = behind(look);
    const lit = (r: number, g: number, b: number, self: number, through: number) => {
      const v = [r, g, b].map((a, i) => Math.round(255 * Math.min(1, bend(a * (self + light[i] * through)))));
      return `rgb(${v.join(" ")})`;
    };
    const around = new Path2D(hole);
    around.rect(-10, -10, width + 20, height + 20);
    ctx.save();
    ctx.clip(around, "evenodd");
    ctx.globalAlpha = way.close * (look.sides ? 1 : look.paper);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = lit(0.42, 0.3, 0.12, 0.06, 0.004);
    ctx.fill(around, "evenodd");
    ctx.lineJoin = "round";
    const stroke = (wide: number, colour: string, shadow: number) => {
      ctx.shadowColor = "rgb(0 0 0 / 0.7)";
      ctx.shadowBlur = shadow * near;
      ctx.lineWidth = Math.max(0.5, 2 * wide * near);
      ctx.strokeStyle = colour;
      ctx.stroke(hole);
    };
    stroke(26, lit(0.33, 0.27, 0.2, 0.05, 0.1), 0);
    stroke(12, lit(0.8, 0.7, 0.55, 0.05, 0.3), 8);
    stroke(4, lit(0.86, 0.8, 0.68, 0.05, 0.75), 0);
    ctx.restore();
  }

  dispose() {
    this.view = this.moving = this.round = this.lit = this.dark = null;
  }
}
