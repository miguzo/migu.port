/**
 * The pictures of the cafeteria: the rendered ones, or stand-ins drawn from
 * the plan. `loadImages` is the only door, both have the same frames and the
 * same meaning, and nothing else has to know which ones it got.
 */
import {
  CHAIR, EYE, FITTING, GLASS, JELLY, MACHINE, OUTSIDE, PANEL, ROOM, ROWS, STOOL, TABLE, TABLES, TRAY,
  PORTRAIT, mirrored, type Frame, type V3,
} from "./plan";
import { drawOutside, drawPerson } from "./standins-outside";

export type Picture = HTMLCanvasElement | HTMLImageElement;
export type Images = {
  /** The room by one row of tubes alone, its reflection in the window included. */
  rows: Picture[];
  /** By the drinks machine alone, and by the snow alone. The window is black. */
  machine: Picture;
  snow: Picture;
  /** White where one sees through the glass, black elsewhere. */
  glass: Picture;
  outside: Picture;
  /** Sixteen drawings of the person, 4 x 4, with alpha. */
  person: Picture;
};

/** True once row1 to row4, machine, snow, glass, outside and person are there. */
const RENDERED = false;
const ART = "/next/image/spaces/cafeteria/";

type RGB = readonly [number, number, number];
type Ctx = CanvasRenderingContext2D;
type View = { f: Frame; w: number; h: number; mirror: boolean };

const MACHINE_LIGHT = 4;
const SNOW_LIGHT = 5;
/** Not a light: everything in front of the window, in black. */
const CUT = -1;

const COLOUR: RGB[] = [
  [0.97, 1, 0.965], [0.97, 1, 0.965], [0.97, 1, 0.965], [0.95, 1, 0.985],
  [1, 0.55, 0.36], [0.27, 0.5, 1],
];
const WHITE: RGB = [0.83, 0.835, 0.82];
const LINO: RGB = [0.6, 0.63, 0.61];
const STEEL: RGB = [0.42, 0.44, 0.45];
const TOP: RGB = [0.86, 0.86, 0.84];
const SEAT: RGB = [0.42, 0.62, 0.58];
const ORANGE: RGB = [0.9, 0.29, 0.06];

const enc = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
};
export const css = (c: RGB, k = 1) =>
  `rgb(${Math.round(enc(c[0] * k) * 255)} ${Math.round(enc(c[1] * k) * 255)} ${Math.round(enc(c[2] * k) * 255)})`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ---------- LIGHT ----------

type Sample = { p: V3; power: number };
const SAMPLES: Sample[][] = [
  ...ROWS.map((z) => FITTING.x.flatMap((x) => [-0.5, 0, 0.5].map((o) => ({ p: [x + o, FITTING.y, z] as V3, power: 0.42 })))),
  [0.95, 1.5].map((y) => ({ p: [(PANEL.x0 + PANEL.x1) / 2, y, MACHINE.z0] as V3, power: 0.4 })),
  [-2.9, -1.4, 0, 1.45].flatMap((x) => [0.8, 2.2].map((y) => ({ p: [x, y, ROOM.z] as V3, power: 0.95 }))),
];

/** Is a table top between this point and this light? */
function shaded(p: V3, s: V3) {
  if (p[1] >= TABLE.y || s[1] <= TABLE.y) return false;
  const k = (TABLE.y - p[1]) / (s[1] - p[1]);
  const x = p[0] + (s[0] - p[0]) * k;
  const z = p[2] + (s[2] - p[2]) * k;
  return TABLES.some((t) => Math.abs(x - t.x) < TABLE.w / 2 && Math.abs(z - t.z) < TABLE.d / 2);
}

/** Light received at p, facing n. */
function lit(p: V3, n: V3, light: number, shadows = false) {
  let e = 0;
  for (const { p: s, power } of SAMPLES[light]) {
    const d: V3 = [s[0] - p[0], s[1] - p[1], s[2] - p[2]];
    const r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + 0.06;
    const r = Math.sqrt(r2);
    const facing = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / r;
    if (facing <= 0) continue;
    // Tubes shine down and a little sideways, the two others straight out.
    const out = light < 4 ? 0.25 + 0.75 * Math.max(0, d[1] / r) : Math.max(0, d[2] / r);
    if (out <= 0 || (shadows && shaded(p, s))) continue;
    e += (power * facing * out) / r2;
  }
  // What a white room gives back to itself.
  if (light < 4) e += 0.06 + 0.075 * Math.exp(-(((p[2] - ROWS[light]) / 4.5) ** 2));
  else if (light === SNOW_LIGHT) e += 0.012 + 0.07 * Math.exp((p[2] - ROOM.z) / 5);
  else e += 0.05 * Math.exp(-Math.hypot(p[0] - 2.8, p[2] - ROOM.z) / 2.2);
  return e;
}

const paint = (p: V3, n: V3, albedo: RGB, light: number, k = 1): RGB => {
  if (light === CUT) return [0, 0, 0];
  const e = lit(p, n, light) * k;
  const c = COLOUR[light];
  return [albedo[0] * c[0] * e, albedo[1] * c[1] * e, albedo[2] * c[2] * e];
};

// ---------- PERSPECTIVE ----------

const NEAR = 0.25;
const depth = (v: View, z: number) => (v.mirror ? mirrored(z) : z);
const scale = (v: View) => v.w / 2 / v.f.hx;

function at(v: View, p: V3): [number, number] {
  const z = Math.max(NEAR, depth(v, p[2]));
  const k = scale(v);
  return [v.w / 2 + ((p[0] - EYE[0]) / z) * k, v.h / 2 - ((p[1] - EYE[1]) / z) * k];
}

function trace(ctx: Ctx, v: View, pts: V3[]) {
  pts.forEach((p, i) => {
    const [x, y] = at(v, p);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

function poly(ctx: Ctx, v: View, pts: V3[], fill: string | CanvasGradient) {
  ctx.beginPath();
  trace(ctx, v, pts);
  ctx.fillStyle = fill;
  ctx.fill();
}

function rod(ctx: Ctx, v: View, a: V3, b: V3, wide: number, albedo: RGB, light: number) {
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const [x0, y0] = at(v, a);
  const [x1, y1] = at(v, b);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineWidth = Math.max(0.7, (wide / depth(v, mid[2])) * scale(v));
  ctx.lineCap = "round";
  ctx.strokeStyle = css(paint(mid, [0, 0.5, v.mirror ? 0.86 : -0.86], albedo, light));
  ctx.stroke();
}

/** A box, seen from the visitor: its front, its side towards the aisle, its top. */
function box(ctx: Ctx, v: View, a: V3, b: V3, albedo: RGB, light: number) {
  const front = v.mirror ? b[2] : a[2];
  const back = v.mirror ? a[2] : b[2];
  const cx = (a[0] + b[0]) / 2;
  const cy = (a[1] + b[1]) / 2;
  if (a[0] > 0 || b[0] < 0) {
    const x = a[0] > 0 ? a[0] : b[0];
    poly(ctx, v, [[x, a[1], front], [x, a[1], back], [x, b[1], back], [x, b[1], front]],
      css(paint([x, cy, (front + back) / 2], [a[0] > 0 ? -1 : 1, 0, 0], albedo, light)));
  }
  if (b[1] < EYE[1]) {
    poly(ctx, v, [[a[0], b[1], front], [b[0], b[1], front], [b[0], b[1], back], [a[0], b[1], back]],
      css(paint([cx, b[1], (front + back) / 2], [0, 1, 0], albedo, light)));
  }
  poly(ctx, v, [[a[0], a[1], front], [b[0], a[1], front], [b[0], b[1], front], [a[0], b[1], front]],
    css(paint([cx, cy, front], [0, 0, v.mirror ? 1 : -1], albedo, light)));
}

function disc(v: View, x: number, y: number, z: number, r: number, squash = 1): V3[] {
  return Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r * squash] as V3;
  });
}

// ---------- THE SHELL ----------

type Plane = "floor" | "ceiling" | "left" | "right" | "far" | "near";

/** The visitor's own wall is behind the eye, and in front of it in the glass. */
const corners = (n: number): Record<Plane, V3[]> => {
  const { x, y, z } = ROOM;
  return {
    floor: [[-x, 0, n], [x, 0, n], [x, 0, z], [-x, 0, z]],
    ceiling: [[-x, y, n], [x, y, n], [x, y, z], [-x, y, z]],
    left: [[-x, 0, n], [-x, y, n], [-x, y, z], [-x, 0, z]],
    right: [[x, 0, n], [x, y, n], [x, y, z], [x, 0, z]],
    far: [[-x, 0, z], [x, 0, z], [x, y, z], [-x, y, z]],
    near: [[-x, 0, 0], [x, 0, 0], [x, y, 0], [-x, y, 0]],
  };
};
const CORNERS = corners(0.3);
const MIRRORED = corners(0);
const NORMAL: Record<Plane, V3> = {
  floor: [0, 1, 0], ceiling: [0, -1, 0], left: [1, 0, 0], right: [-1, 0, 0], far: [0, 0, -1], near: [0, 0, 1],
};

const soft = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const inWindow = (x: number, y: number, blur: number) =>
  soft(GLASS.x0 - blur, GLASS.x0 + blur, x) * soft(GLASS.x1 + blur, GLASS.x1 - blur, x) *
  soft(GLASS.y0 - blur, GLASS.y0 + blur, y) * soft(GLASS.y1 + blur, GLASS.y1 - blur, y);

/** What a waxed surface at height h shows of the far end of the room. */
function gloss(p: V3, light: number, mirror: boolean) {
  if (mirror) return 0;
  const slope = (EYE[1] - p[1]) / p[2];
  const y = p[1] + slope * (ROOM.z - p[2]);
  const x = p[0] + (p[0] / p[2]) * (ROOM.z - p[2]);
  const rough = 0.12 + (ROOM.z - p[2]) * 0.05;
  if (light === SNOW_LIGHT) return 0.34 * inWindow(x, y, rough);
  if (light === MACHINE_LIGHT) {
    return 0.5 * Math.exp(-(((x - 2.75) / (0.3 + rough)) ** 2)) * soft(0.2, 1.1, y) * soft(2.6, 1.6, y);
  }
  // The tubes themselves, stretched towards the visitor.
  const hit = p[2] + (FITTING.y - p[1]) / slope;
  const px = p[0] * (hit / p[2]);
  let g = 0;
  for (const f of FITTING.x) g += soft(1.1, 0.5, Math.abs(px - f));
  return 0.32 * g * Math.exp(-(((hit - ROWS[light]) / 1.6) ** 2));
}

/**
 * A wall, a floor: its light is soft, so it is worked out on a coarse grid
 * and stretched, inside a sharp outline.
 */
function plane(ctx: Ctx, v: View, which: Plane, albedo: RGB, light: number, hole?: V3[]) {
  const outline = (v.mirror ? MIRRORED : CORNERS)[which];
  ctx.save();
  ctx.beginPath();
  trace(ctx, v, outline);
  if (hole) trace(ctx, v, hole);
  if (light === CUT) {
    ctx.fillStyle = "#000";
    ctx.fill("evenodd");
    ctx.restore();
    return;
  }
  ctx.clip("evenodd");
  const cell = which === "floor" ? 5 : 9;
  const pts = outline.map((p) => at(v, p));
  const x0 = Math.floor(clamp(Math.min(...pts.map((p) => p[0])), 0, v.w) / cell) - 1;
  const x1 = Math.ceil(clamp(Math.max(...pts.map((p) => p[0])), 0, v.w) / cell) + 1;
  const y0 = Math.floor(clamp(Math.min(...pts.map((p) => p[1])), 0, v.h) / cell) - 1;
  const y1 = Math.ceil(clamp(Math.max(...pts.map((p) => p[1])), 0, v.h) / cell) + 1;
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const small = canvas(w, h);
  const sctx = small.getContext("2d")!;
  const data = sctx.createImageData(w, h);
  const k = scale(v);
  const c = COLOUR[light];
  const n = NORMAL[which];
  const deep = v.mirror ? 2 * ROOM.z : ROOM.z;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const tx = ((x0 + i + 0.5) * cell - v.w / 2) / k;
      const ty = -((y0 + j + 0.5) * cell - v.h / 2) / k;
      let z = deep;
      if (which === "floor") z = ty < 0 ? -EYE[1] / ty : deep;
      else if (which === "ceiling") z = ty > 0 ? (ROOM.y - EYE[1]) / ty : deep;
      else if (which === "left" || which === "right") z = ROOM.x / Math.max(1e-4, Math.abs(tx));
      else z = v.mirror ? (which === "near" ? deep : ROOM.z) : ROOM.z;
      z = clamp(z, 0.3, deep);
      const p: V3 = [
        clamp(tx * z, -ROOM.x, ROOM.x), clamp(EYE[1] + ty * z, 0, ROOM.y), clamp(depth(v, z), 0, ROOM.z),
      ];
      const e = lit(p, n, light, which === "floor");
      const g = which === "floor" ? gloss(p, light, v.mirror) : 0;
      const o = (j * w + i) * 4;
      for (let q = 0; q < 3; q++) data.data[o + q] = enc(c[q] * (albedo[q] * e + g)) * 255 + Math.random();
      data.data[o + 3] = 255;
    }
  }
  sctx.putImageData(data, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, x0 * cell, y0 * cell, w * cell, h * cell);
  ctx.restore();
}

export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

const windowCorners: V3[] = [
  [GLASS.x0, GLASS.y0, ROOM.z], [GLASS.x1, GLASS.y0, ROOM.z],
  [GLASS.x1, GLASS.y1, ROOM.z], [GLASS.x0, GLASS.y1, ROOM.z],
];

/** Lines and panels on the shell. Black with alpha dims every light alike. */
function details(ctx: Ctx, v: View) {
  const { x, y, z } = ROOM;
  const line = (a: V3, b: V3, wide: number, alpha: number) => {
    const [x0, y0] = at(v, a);
    const [x1, y1] = at(v, b);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = Math.max(0.6, (wide / Math.max(2, depth(v, (a[2] + b[2]) / 2))) * scale(v));
    ctx.strokeStyle = `rgb(0 0 0 / ${alpha})`;
    ctx.stroke();
  };
  // Lino in squares of 50 cm.
  for (let i = -9; i < 9; i++) {
    for (let j = v.mirror ? 0 : 6; j < 28; j++) {
      if ((i + j) & 1) continue;
      poly(ctx, v, [[i / 2, 0, j / 2], [(i + 1) / 2, 0, j / 2], [(i + 1) / 2, 0, (j + 1) / 2], [i / 2, 0, (j + 1) / 2]], "rgb(0 0 0 / 0.085)");
    }
  }
  // Ceiling tiles.
  for (let i = -3; i <= 3; i++) line([i * 1.2, y, 0.4], [i * 1.2, y, z], 0.016, 0.16);
  for (let j = 1; j < 12; j++) line([-x, y, j * 1.2], [x, y, j * 1.2], 0.016, 0.16);
  // A band of mint paint along both walls, as in any school.
  for (const s of [-x, x]) {
    poly(ctx, v, [[s, 0, 0.3], [s, 1.12, 0.3], [s, 1.12, z], [s, 0, z]], "rgb(22 88 74 / 0.17)");
    line([s, 1.12, 0.3], [s, 1.12, z], 0.02, 0.18);
    line([s, 0.05, 0.3], [s, 0.05, z], 0.1, 0.3);
  }
  // The counter, shut.
  poly(ctx, v, [[-x, 1.02, 5], [-x, 2.15, 5], [-x, 2.15, 10], [-x, 1.02, 10]], "rgb(0 0 0 / 0.13)");
  for (let i = 0; i <= 14; i++) line([-x, 1.02 + i * 0.08, 5], [-x, 1.02 + i * 0.08, 10], 0.012, 0.15);
  // Two doors with round windows, on the other side.
  for (const a of [7, 8]) {
    poly(ctx, v, [[x, 0, a], [x, 2.1, a], [x, 2.1, a + 0.96], [x, 0, a + 0.96]], "rgb(0 0 0 / 0.12)");
    const ring = Array.from({ length: 18 }, (_, i) => {
      const q = (i / 18) * Math.PI * 2;
      return [x, 1.55 + Math.sin(q) * 0.17, a + 0.48 + Math.cos(q) * 0.17] as V3;
    });
    poly(ctx, v, ring, "rgb(0 0 0 / 0.6)");
  }
}

/** The wall the visitor looks through. Seen in the window only. */
function ownWall(ctx: Ctx, v: View, light: number) {
  plane(ctx, v, "near", WHITE, light);
  const k = Math.min(1, lit([0, 1.4, 0], [0, 0, 1], light) * 1.3);
  poly(ctx, v, [[-0.42, 0.75, 0], [0.4, 0.8, 0], [0.44, 2.1, 0], [-0.38, 2.14, 0]], css([0.6, 0.42, 0.16], k));
  poly(ctx, v, [[-0.42, 1.6, 0], [-0.1, 1.7, 0], [0.42, 1.55, 0], [0.44, 2.1, 0], [-0.38, 2.14, 0]], css([0.08, 0.2, 0.2], k));
  poly(ctx, v, [[0.1, 0.8, 0], [0.4, 0.8, 0], [0.42, 1.3, 0], [0.2, 1.2, 0]], css([0.55, 0.12, 0.05], k));
  // The hole.
  poly(ctx, v, [
    [-0.17, 1.12, 0], [-0.05, 1.05, 0], [0.12, 1.1, 0], [0.2, 1.3, 0], [0.16, 1.6, 0], [0.05, 1.75, 0], [-0.12, 1.7, 0], [-0.2, 1.42, 0],
  ], css([0.012, 0.011, 0.01], k));
}

function fittings(ctx: Ctx, v: View, light: number) {
  ROWS.forEach((z, row) => {
    for (const x of FITTING.x) {
      const w = FITTING.w / 2;
      const d = FITTING.d / 2;
      const y = FITTING.y;
      const own = row === light;
      poly(ctx, v, [[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d]],
        own ? css([0.72, 0.76, 0.74]) : css(paint([x, y, z], [0, -1, 0], WHITE, light, 0.85)));
      if (!v.mirror) {
        poly(ctx, v, [[x - w, y, z - d], [x + w, y, z - d], [x + w, ROOM.y, z - d], [x - w, ROOM.y, z - d]],
          own ? css([0.5, 0.53, 0.52]) : css(paint([x, y, z], [0, 0, -1], WHITE, light)));
      }
      for (const o of [-0.07, 0.07]) {
        const [x0, y0] = at(v, [x - w * 0.94, y - 0.02, z + o]);
        const [x1] = at(v, [x + w * 0.94, y - 0.02, z + o]);
        const t = Math.max(1, (0.042 / depth(v, z)) * scale(v));
        ctx.fillStyle = own ? "#fff" : css(paint([x, y, z], [0, -1, 0], [0.5, 0.5, 0.5], light));
        ctx.fillRect(x0, y0 - t / 2, x1 - x0, t);
      }
      if (own) {
        // The air and the eye spread a little of it.
        const [cx, cy] = at(v, [x, y, z]);
        const r = (1.25 / depth(v, z)) * scale(v);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.translate(cx, cy);
        ctx.scale(1, 0.34);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, "rgb(225 255 245 / 0.34)");
        g.addColorStop(0.45, "rgb(215 250 242 / 0.11)");
        g.addColorStop(1, "rgb(210 250 240 / 0)");
        ctx.fillStyle = g;
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
        ctx.restore();
      }
    }
  });
}

/** Frame, posts and sill of the long window. */
function frame(ctx: Ctx, v: View, light: number) {
  const { x0, x1, y0, y1, panes } = GLASS;
  const z = ROOM.z - 0.03;
  const bar = (a: number, b: number, c: number, d: number) =>
    poly(ctx, v, [[a, c, z], [b, c, z], [b, d, z], [a, d, z]],
      css(paint([(a + b) / 2, (c + d) / 2, z], [0, 0, -1], [0.62, 0.64, 0.64], light, light === SNOW_LIGHT ? 2.4 : 0.8)));
  for (let i = 0; i <= panes; i++) {
    const x = x0 + ((x1 - x0) * i) / panes;
    bar(x - 0.03, x + 0.03, y0, y1);
  }
  bar(x0 - 0.05, x1 + 0.05, y1 - 0.03, y1 + 0.05);
  bar(x0 - 0.05, x1 + 0.05, y0 - 0.05, y0 + 0.03);
  box(ctx, v, [x0 - 0.1, y0 - 0.09, ROOM.z - 0.2], [x1 + 0.1, y0 - 0.05, ROOM.z], WHITE, light);
}

/** An evening on a beach, on the front of a machine that sells cold drinks. */
function machine(ctx: Ctx, v: View, light: number) {
  const { x0, x1, y1, z0 } = MACHINE;
  box(ctx, v, [x0, 0.06, z0], [x1, y1, ROOM.z], [0.52, 0.6, 0.66], light);
  if (light === CUT) return;
  const z = z0 - 0.005;
  const own = light === MACHINE_LIGHT;
  const k = own ? 1 : 0.55 * lit([2.8, 1.2, z], [0, 0, -1], light);
  const tint: RGB = own ? [1, 1, 1] : COLOUR[light];
  const col = (c: RGB) => css([c[0] * tint[0], c[1] * tint[1], c[2] * tint[2]], k);
  const [px, py] = at(v, [PANEL.x0, PANEL.y1, z]);
  const [qx, qy] = at(v, [PANEL.x1, PANEL.y0, z]);
  const w = qx - px;
  const h = qy - py;
  const g = ctx.createLinearGradient(0, py, 0, qy);
  g.addColorStop(0, col([0.95, 0.2, 0.22]));
  g.addColorStop(0.35, col([1, 0.45, 0.16]));
  g.addColorStop(0.6, col([1, 0.72, 0.3]));
  g.addColorStop(0.61, col([0.1, 0.5, 0.6]));
  g.addColorStop(0.8, col([0.25, 0.75, 0.75]));
  g.addColorStop(0.81, col([1, 0.8, 0.5]));
  g.addColorStop(1, col([0.95, 0.68, 0.36]));
  ctx.fillStyle = g;
  ctx.fillRect(px, py, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(px, py, w, h);
  ctx.clip();
  ctx.fillStyle = col([1, 0.95, 0.7]);
  ctx.beginPath();
  ctx.arc(px + w * 0.36, py + h * 0.5, w * 0.17, 0, 7);
  ctx.fill();
  // The palm tree.
  ctx.strokeStyle = ctx.fillStyle = col([0.05, 0.03, 0.06]);
  ctx.lineWidth = w * 0.06;
  ctx.beginPath();
  ctx.moveTo(px + w * 0.84, py + h * 0.92);
  ctx.quadraticCurveTo(px + w * 0.82, py + h * 0.55, px + w * 0.62, py + h * 0.27);
  ctx.stroke();
  ctx.lineWidth = w * 0.05;
  for (const [a, b] of [[-0.42, 0.06], [-0.3, -0.1], [0.05, -0.15], [0.32, -0.06], [0.36, 0.1], [-0.2, 0.16]]) {
    ctx.beginPath();
    ctx.moveTo(px + w * 0.62, py + h * 0.27);
    ctx.quadraticCurveTo(px + w * (0.62 + a * 0.5), py + h * (0.27 + b - 0.08), px + w * (0.62 + a), py + h * (0.27 + b + 0.05));
    ctx.stroke();
  }
  ctx.restore();
  for (let i = 0; i < 6; i++) {
    const [bx, by] = at(v, [3.07, 1.62 - i * 0.12, z]);
    const [cx, cy] = at(v, [3.2, 1.55 - i * 0.12, z]);
    ctx.fillStyle = col(i === 4 ? [0.9, 0.1, 0.08] : [0.9, 0.9, 0.82]);
    ctx.fillRect(bx, by, cx - bx, cy - by);
  }
  poly(ctx, v, [[2.56, 0.28, z], [2.96, 0.28, z], [2.96, 0.5, z], [2.56, 0.5, z]], css([0.02, 0.02, 0.022], own ? 0.4 : k));
}

function table(ctx: Ctx, v: View, t: { x: number; z: number }, light: number) {
  const near = v.mirror ? 1 : -1;
  const stool = (dx: number, side: number) => {
    const x = t.x + dx;
    const z = t.z + side * STOOL.dz;
    rod(ctx, v, [x, 0.14, z], [x, 0.14, t.z], 0.04, STEEL, light);
    rod(ctx, v, [x, 0.01, z], [x, STOOL.y - 0.03, z], 0.05, STEEL, light);
    poly(ctx, v, disc(v, x, STOOL.y - 0.04, z, STOOL.r), css(paint([x, STOOL.y, z], [0, 0, near], SEAT, light, 0.55)));
    poly(ctx, v, disc(v, x, STOOL.y, z, STOOL.r), css(paint([x, STOOL.y, z], [0, 1, 0], SEAT, light)));
  };
  for (const dx of [-STOOL.dx, STOOL.dx]) stool(dx, -near);
  for (const dx of [-0.85, 0.85]) {
    for (const dz of [-0.26, 0.26]) rod(ctx, v, [t.x + dx, 0.04, t.z + dz], [t.x + dx * 0.9, 0.7, t.z + dz * 0.6], 0.03, STEEL, light);
    rod(ctx, v, [t.x + dx, 0.05, t.z - 0.3], [t.x + dx, 0.05, t.z + 0.3], 0.035, STEEL, light);
  }
  rod(ctx, v, [t.x - 0.8, 0.4, t.z], [t.x + 0.8, 0.4, t.z], 0.03, STEEL, light);
  const a: V3 = [t.x - TABLE.w / 2, TABLE.y - TABLE.thick, t.z - TABLE.d / 2];
  const b: V3 = [t.x + TABLE.w / 2, TABLE.y, t.z + TABLE.d / 2];
  box(ctx, v, a, b, TOP, light);
  if (light !== CUT) {
    // The top again, with the light changing along it, and its shine.
    const [l] = at(v, [a[0], b[1], t.z]);
    const [r] = at(v, [b[0], b[1], t.z]);
    const g = ctx.createLinearGradient(l, 0, r, 0);
    for (let i = 0; i <= 8; i++) {
      const p: V3 = [a[0] + (TABLE.w * i) / 8, TABLE.y, t.z];
      const s = gloss(p, light, v.mirror) * 0.8;
      const c = paint(p, [0, 1, 0], TOP, light);
      const m = COLOUR[light];
      g.addColorStop(i / 8, css([c[0] + s * m[0], c[1] + s * m[1], c[2] + s * m[2]]));
    }
    poly(ctx, v, [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]], g);
  }
  if (t.z === 5.2 && t.x > 0) tray(ctx, v, light);
  for (const dx of [-STOOL.dx, STOOL.dx]) stool(dx, near);
}

function tray(ctx: Ctx, v: View, light: number) {
  const y = TABLE.y + 0.012;
  const { x, z, w, d } = TRAY;
  const up: V3 = [0, 1, 0];
  const flat = (c: RGB, k = 1) => css(paint([x, y, z], up, c, light, k));
  poly(ctx, v, [[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y + 0.012, z + d / 2], [x - w / 2, y + 0.012, z + d / 2]], flat([0.5, 0.2, 0.12]));
  poly(ctx, v, [[x - w / 2, y - 0.012, z - d / 2], [x + w / 2, y - 0.012, z - d / 2], [x + w / 2, y + 0.012, z - d / 2], [x - w / 2, y + 0.012, z - d / 2]], flat([0.36, 0.13, 0.08], 0.7));
  poly(ctx, v, disc(v, JELLY.x, y + 0.012, JELLY.z, 0.095), flat([0.85, 0.85, 0.82]));
  // A glass, half drunk.
  const gx = x + 0.13;
  box(ctx, v, [gx - 0.028, y, z + 0.02], [gx + 0.028, y + 0.05, z + 0.06], [0.75, 0.42, 0.1], light);
  const [ax, ay] = at(v, [gx - 0.03, y + 0.115, z]);
  const [bx, by] = at(v, [gx + 0.03, y, z]);
  ctx.strokeStyle = light === CUT ? "#000" : css(COLOUR[light], lit([gx, y, z], up, light) * 0.7);
  ctx.lineWidth = Math.max(0.6, 0.004 * (scale(v) / depth(v, z)));
  ctx.strokeRect(ax, ay, bx - ax, by - ay);
  // The green jelly.
  const jy = y + 0.014;
  const [l, bottom] = at(v, [JELLY.x - JELLY.r, jy, JELLY.z]);
  const [r, top] = at(v, [JELLY.x + JELLY.r, jy + JELLY.h, JELLY.z]);
  const n = (r - l) * 0.14;
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(l, bottom);
    ctx.quadraticCurveTo(l + n, top + (bottom - top) * 0.2, l + n * 1.4, top);
    ctx.lineTo(r - n * 1.4, top);
    ctx.quadraticCurveTo(r - n, top + (bottom - top) * 0.2, r, bottom);
    ctx.closePath();
  };
  shape();
  ctx.fillStyle = flat([0.08, 0.72, 0.13]);
  ctx.fill();
  if (light !== CUT) {
    ctx.fillStyle = flat([0.5, 1, 0.45]);
    ctx.fillRect(l + n * 1.5, top, r - l - n * 3, Math.max(1, (bottom - top) * 0.16));
  }
}

function chair(ctx: Ctx, v: View, light: number) {
  const a = (CHAIR.turn * Math.PI) / 180;
  const w = (dx: number, y: number, dz: number): V3 =>
    [CHAIR.x + dx * Math.cos(a) - dz * Math.sin(a), y, CHAIR.z + dx * Math.sin(a) + dz * Math.cos(a)];
  // It faces +x: the back is at -x.
  for (const [dx, dz] of [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]]) {
    rod(ctx, v, w(dx * 1.1, 0.01, dz * 1.1), w(dx * 0.8, 0.44, dz * 0.8), 0.022, STEEL, light);
  }
  const seat = [w(-0.2, 0.45, -0.21), w(0.21, 0.46, -0.21), w(0.23, 0.45, 0), w(0.21, 0.46, 0.21), w(-0.2, 0.45, 0.21)];
  poly(ctx, v, seat, css(paint([CHAIR.x, 0.45, CHAIR.z], [0, 1, 0], ORANGE, light)));
  rod(ctx, v, seat[0], seat[1], 0.025, ORANGE, light);
  const back = [w(-0.2, 0.46, -0.2), w(-0.25, 0.62, -0.22), w(-0.29, 0.82, -0.17), w(-0.29, 0.83, 0.17), w(-0.25, 0.62, 0.22), w(-0.2, 0.46, 0.2)];
  poly(ctx, v, back, css(paint([CHAIR.x - 0.2, 0.65, CHAIR.z], [0.7, 0.35, v.mirror ? 0.6 : -0.6], ORANGE, light, 0.92)));
  rod(ctx, v, back[2], back[3], 0.022, ORANGE, light);
}

/** What stands on the floor hides a little of it, under any light. */
function contact(ctx: Ctx, v: View) {
  const spot = (x: number, z: number, r: number, alpha: number) => {
    const [cx, cy] = at(v, [x, 0, z]);
    const k = scale(v) / depth(v, z);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, clamp(EYE[1] / depth(v, z), 0.04, 0.5));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * k);
    g.addColorStop(0, `rgb(0 0 0 / ${alpha})`);
    g.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = g;
    ctx.fillRect(-r * k, -r * k, 2 * r * k, 2 * r * k);
    ctx.restore();
  };
  for (const t of TABLES) {
    for (const dx of [-STOOL.dx, STOOL.dx]) for (const dz of [-STOOL.dz, STOOL.dz]) spot(t.x + dx, t.z + dz, 0.27, 0.42);
    for (const dx of [-0.85, 0.85]) spot(t.x + dx, t.z, 0.35, 0.35);
  }
  spot(CHAIR.x, CHAIR.z, 0.42, 0.4);
  spot(2.85, MACHINE.z0 + 0.2, 0.8, 0.5);
}

function furniture(ctx: Ctx, v: View, light: number) {
  const things = [
    ...TABLES.map((t) => ({ z: t.z, draw: () => table(ctx, v, t, light) })),
    { z: CHAIR.z, draw: () => chair(ctx, v, light) },
  ];
  things.sort((a, b) => depth(v, b.z) - depth(v, a.z)).forEach((t) => t.draw());
}

function room(f: Frame, light: number) {
  const c = canvas(f.w, f.h);
  const ctx = c.getContext("2d", { alpha: false })!;
  const v: View = { f, w: f.w, h: f.h, mirror: false };
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, f.w, f.h);
  if (light === CUT) poly(ctx, v, windowCorners, "#fff");
  if (light >= 0 && light < 4) {
    const m: View = { ...v, mirror: true };
    ctx.save();
    ctx.beginPath();
    trace(ctx, v, windowCorners);
    ctx.clip();
    for (const p of ["ceiling", "floor", "left", "right"] as const) plane(ctx, m, p, p === "floor" ? LINO : WHITE, light);
    details(ctx, m);
    ownWall(ctx, m, light);
    contact(ctx, m);
    fittings(ctx, m, light);
    furniture(ctx, m, light);
    // Glass gives back about half, and a little green.
    ctx.fillStyle = "rgb(2 10 10 / 0.3)";
    ctx.fillRect(0, 0, f.w, f.h);
    ctx.restore();
  }
  plane(ctx, v, "far", WHITE, light, windowCorners);
  for (const p of ["ceiling", "floor", "left", "right"] as const) plane(ctx, v, p, p === "floor" ? LINO : WHITE, light);
  if (light !== CUT) {
    details(ctx, v);
    contact(ctx, v);
  }
  frame(ctx, v, light);
  machine(ctx, v, light);
  if (light !== CUT) fittings(ctx, v, light);
  furniture(ctx, v, light);
  return c;
}

/** Lets the page breathe between two pictures. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function drawImages(f: Frame, cancelled: () => boolean): Promise<Images | null> {
  const lights: HTMLCanvasElement[] = [];
  for (const light of [0, 1, 2, 3, MACHINE_LIGHT, SNOW_LIGHT, CUT]) {
    if (cancelled()) return null;
    lights.push(room(f, light));
    await breathe();
  }
  const outside = drawOutside(canvas(OUTSIDE.w, OUTSIDE.h));
  const person = drawPerson(canvas(1024, 2048));
  await breathe();
  return cancelled() ? null : {
    rows: lights.slice(0, 4), machine: lights[4], snow: lights[5], glass: lights[6], outside, person,
  };
}

const picture = (name: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(name));
    img.src = `${ART}${name}.webp`;
  });

async function fetchImages(f: Frame): Promise<Images> {
  const size = f === PORTRAIT ? "-small" : "";
  const [row1, row2, row3, row4, machine, snow, glass, outside, person] = await Promise.all(
    ["row1", "row2", "row3", "row4", "machine", "snow", "glass", "outside", "person"].map((n) => picture(n + size))
  );
  return { rows: [row1, row2, row3, row4], machine, snow, glass, outside, person };
}

/** Rejects when a picture is missing. Null when nobody wants them any more. */
export async function loadImages(f: Frame, cancelled: () => boolean): Promise<Images | null> {
  if (!RENDERED) return drawImages(f, cancelled);
  const images = await fetchImages(f);
  return cancelled() ? null : images;
}
