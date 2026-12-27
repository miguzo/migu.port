/**
 * The same visit without WebGL: the light passes are laid over each other on a
 * plain canvas. Sums are wrong in this colour space, so they are bent back to
 * roughly what the eye would get. Fewer flakes, simpler paper, same gesture.
 */
import { FLAP, PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import { TEAR, type Point } from "./hole";
import { EYE, OUTSIDE, PERSON } from "./plan";
import { behind, type Look } from "./renderer";
import { canvas as sheet, type Images } from "./standins";
import { CELL, POSES } from "./standins-outside";

const LEAN_Y = -0.035;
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

const FLAKES = Array.from({ length: 150 }, (_, i) => {
  const r = (n: number) => {
    const s = Math.sin(i * 78.2 + n * 37.7) * 43758.5453;
    return s - Math.floor(s);
  };
  return { x: r(1), y: r(2), z: i < 26 ? 14.5 : 15.6 + 14 * r(3), r: 0.008 + 0.007 * r(4), s: r(5) * 7 };
});

export class FlatRenderer {
  private ctx: CanvasRenderingContext2D;
  private images: Images | null = null;
  private wall: HTMLImageElement | null = null;
  private frame: Point[] = [];
  private tear: Point[] = [];
  private window = sheet(1, 1);

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("No canvas");
    this.ctx = ctx;
  }

  put(images: Images) { this.images = images; }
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
    this.frame.forEach(([fx, fy], i) => {
      const [tx, ty] = this.tear[i];
      // Shut, it is a line along the middle of the strip.
      const middle = TEAR.x + (ty - TEAR.y) * 0.17;
      let x = way.x + (middle + (tx - middle) * Math.max(0, 1 - way.shut / 27) - TEAR.x) * way.k;
      let y = way.y + (ty - TEAR.y) * way.k;
      x += (fx - look.shift.x - x) * way.open;
      y += (fy - look.shift.y - y) * way.open;
      const g = 20 * look.press.amount * Math.exp(-((x - look.press.x) ** 2 + (y - look.press.y) ** 2) / 14400);
      const l = Math.hypot(x - way.x, y - way.y) || 1;
      hole.lineTo(x + ((x - way.x) / l) * g, y + ((y - way.y) / l) * g);
    });
    hole.closePath();

    ctx.save();
    ctx.clip(hole);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    if (this.images && way.dazzle < 1) this.room(this.images, look, width, height);
    ctx.globalAlpha = Math.max(way.dazzle, 1 - look.lids);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = way.dazzle > 0 ? "rgb(199 214 222)" : "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    if (way.close > 0) this.paper(hole, look, width, height);
  }

  private room(images: Images, look: Look, width: number, height: number) {
    const { ctx } = this;
    const { frame: f, way, exposure: e } = look;
    const k = look.focal * look.lean;
    const cx = way.x - look.look.x * k;
    const cy = way.y + LEAN_Y * (look.lean - 1) * look.focal + look.look.y * k;
    const place = (c: CanvasRenderingContext2D, image: CanvasImageSource) =>
      c.drawImage(image, cx - f.hx * k, cy - f.hy * k, 2 * f.hx * k, 2 * f.hy * k);
    const sum = look.rows.reduce((a, b) => a + b, 0);
    const over = 1 / (1 + 2.2 * sum);
    const add = (image: CanvasImageSource, alpha: number) => {
      if (alpha < 0.004) return;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(1, alpha);
      place(ctx, image);
    };
    if (sum > 0) images.rows.forEach((image, i) => add(image, (look.rows[i] * bend(e * sum)) / sum));
    add(images.machine, bend(0.115 * e) * over);
    add(images.snow, bend(0.078 * e) * over);

    // What is behind the glass, cut out by everything in front of it.
    const win = this.window;
    if (win.width !== Math.ceil(width) || win.height !== Math.ceil(height)) {
      win.width = Math.ceil(width);
      win.height = Math.ceil(height);
    }
    const c = win.getContext("2d")!;
    c.globalCompositeOperation = "source-over";
    const X = (x: number) => cx + x * k;
    const Y = (y: number) => cy - y * k;
    c.drawImage(images.outside, X(OUTSIDE.x0), Y(OUTSIDE.y1), (OUTSIDE.x1 - OUTSIDE.x0) * k, (OUTSIDE.y1 - OUTSIDE.y0) * k);
    const time = Math.max(0, look.time);
    const snow = (front: boolean) => {
      c.fillStyle = front ? "rgb(206 220 243)" : "rgb(176 196 228)";
      for (const { x, y, z, r, s } of FLAKES) {
        if (z < 15 !== front) continue;
        const u = (x + time * 0.004 + 0.006 * Math.sin(time * 0.5 + s)) % 1;
        const v = (y + (time * 0.6) / z / (OUTSIDE.y1 - OUTSIDE.y0)) % 1;
        const size = Math.max(0.8, (r / z) * k);
        c.beginPath();
        c.arc(X(OUTSIDE.x0 + u * (OUTSIDE.x1 - OUTSIDE.x0)), Y(OUTSIDE.y1 - v * (OUTSIDE.y1 - OUTSIDE.y0)), size, 0, 7);
        c.fill();
      }
    };
    snow(false);
    const pose = look.pose[2] > 0.5 ? look.pose[1] : look.pose[0];
    const pw = (images.person as HTMLCanvasElement).width / POSES.cols;
    const ph = (images.person as HTMLCanvasElement).height / POSES.rows;
    c.drawImage(
      images.person, (pose % POSES.cols) * pw, Math.floor(pose / POSES.cols) * ph, pw, ph,
      X((PERSON.x - CELL.w / 2) / PERSON.z), Y((CELL.h - CELL.foot - EYE[1]) / PERSON.z),
      (CELL.w / PERSON.z) * k, (CELL.h / PERSON.z) * k
    );
    snow(true);
    c.globalCompositeOperation = "multiply";
    place(c, images.glass);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, bend(0.1 * e) * over);
    ctx.drawImage(win, 0, 0, width, height);
  }

  private paper(hole: Path2D, look: Look, width: number, height: number) {
    const { ctx } = this;
    const { way } = look;
    const near = way.k / way.near;
    const light = behind(look);
    const lit = (r: number, g: number, b: number, self: number, through: number) => {
      const v = [r, g, b].map((a, i) => Math.round(255 * Math.min(1, bend(a * (self + light[i] * through)))));
      return `rgb(${v.join(" ")})`;
    };
    const around = new Path2D(hole);
    around.rect(-10, -10, width + 20, height + 20);
    ctx.save();
    ctx.clip(around, "evenodd");
    ctx.globalAlpha = way.close;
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

  dispose() { this.images = null; }
}
