import { GLASS } from "@/components/hub/geometry";

/**
 * Every picture of the glass, behind one function: `pictures()`.
 *
 * She is a piece of the hub picture, pixel by pixel, and is never painted over.
 * The rest (leather, droplets, noise) is drawn here in code.
 */

export type Pictures = {
  /** Her, as she is in the hub picture. FACE says where that is. */
  face: HTMLImageElement;
  /** What of that belongs to whom, see paintMask. */
  mask: ImageData;
  /** Her, far out of focus, VEILED times brighter. */
  veiled: ImageData;
  /** Tile. Red: height. Green: how worn, so how pale. */
  leather: TexImageSource & CanvasImageSource;
  /** Tile of droplets. Red, green: slope. Blue: height. Alpha: when it appears. */
  droplets: ImageData;
  /** Tile. Four soft noises of different grain. */
  noise: ImageData;
};

/** The part of carsnew.png in face.webp, in the picture's own pixels. */
export const FACE = { x: 1170, y: 392, w: 324, h: 476 };
export const FACE_SRC = "/next/image/spaces/glass/face.webp";
/** The middle of her face and its height, in the same pixels. */
export const FACE_CENTRE = { x: 1303, y: 590 };
export const FACE_HEIGHT = 285;
export const EYES = [{ x: 1263, y: 596 }, { x: 1338, y: 595 }];
/** The edge of the desk, reflected in the glass across her: y at x, and its slope. */
export const SEAM = { x: 1220, y: 601.5, slope: 0.0735 };
export const VEILED = 4;

type Plane = Float32Array;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Linear 0 to 1 in, sRGB byte out, from a table: this runs on phones. */
const SRGB = Uint8Array.from({ length: 4096 }, (_, i) => {
  const v = i / 4095;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
});
const toSrgb = (v: number) => SRGB[Math.round(clamp(v, 0, 1) * 4095)];

/** The same numbers on every visit. */
export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Three box blurs, close enough to a gaussian. `wrap` keeps a tile a tile. */
function blur(src: Plane, w: number, h: number, sigma: number, wrap = false): Plane {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  const at = (i: number, n: number) => (wrap ? ((i % n) + n) % n : clamp(i, 0, n - 1));
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[y * w + at(k, w)];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = sum / (2 * r + 1);
        sum += a[y * w + at(x + r + 1, w)] - a[y * w + at(x - r, w)];
      }
    }
    [a, b] = [b, a];
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[at(k, h) * w + x];
      for (let y = 0; y < h; y++) {
        b[y * w + x] = sum / (2 * r + 1);
        sum += a[at(y + r + 1, h) * w + x] - a[at(y - r, h) * w + x];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/**
 * Where the opening in the desk is, seen in the crop. Red: everything that is
 * not behind the glass (leather, chair). Green: what is behind it. Blue: only
 * her, once the room around her has gone into the dark.
 */
export function paintMask(w: number, h: number, outline: readonly (readonly [number, number])[]) {
  const { canvas, ctx } = sheet(w, h);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (const [x, y] of outline) ctx.lineTo(((x - FACE.x) / FACE.w) * w, ((y - FACE.y) / FACE.h) * h);
  ctx.closePath();
  ctx.fill();
  const rgba = ctx.getImageData(0, 0, w, h).data;
  canvas.width = 0;
  const hole = Float32Array.from({ length: w * h }, (_, i) => rgba[i * 4 + 3] / 255);
  const edge = blur(hole, w, h, 1);
  const deep = blur(hole, w, h, 6);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const X = (((i % w) + 0.5) / w) * FACE.w + FACE.x;
    const Y = ((Math.floor(i / w) + 0.5) / h) * FACE.h + FACE.y;
    // The edge of the chair has a light on it. Its shadow starts above that.
    const inside = step(0.52, 0.93, deep[i]);
    const round = Math.hypot((X - 1303) / 104, (Y - 594) / (Y < 594 ? 160 : 196));
    // The chair stands before her chin. Up close there is no chair: she ends in the dark.
    const chin = step(737, 712, Y);
    out[i * 4] = 255 * (1 - edge[i]);
    out[i * 4 + 1] = 255 * inside;
    out[i * 4 + 2] = 255 * inside * step(1.15, 0.6, round) * step(1208, 1236, X) * chin;
    out[i * 4 + 3] = 255;
  }
  return toData(out, w, h);
}

/** Her, far out of focus: what fog lets through. */
export function paintVeiled(rgba: Uint8ClampedArray, mask: Uint8ClampedArray, w: number, h: number) {
  const out = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let c = 0; c < 3; c++) {
    const plane = Float32Array.from({ length: w * h }, (_, i) => toLinear(rgba[i * 4 + c] / 255) * (mask[i * 4 + 2] / 255));
    const soft = blur(plane, w, h, (11 * w) / FACE.w);
    // Stored brighter, or eight bits would not be enough down there.
    for (let i = 0; i < w * h; i++) out[i * 4 + c] = toSrgb(soft[i] * VEILED);
  }
  return toData(out, w, h);
}

/** Leather: pores, a few creases, wear on what stands out. */
export function paintLeather(size: number) {
  const roll = dice(7);
  const n = size * size;
  const white = () => Float32Array.from({ length: n }, () => roll() - 0.5);
  const even = (p: Plane) => {
    let s = 0;
    for (const v of p) s += v * v;
    const k = 1 / Math.sqrt(s / n || 1);
    return p.map((v) => v * k);
  };
  // Pebbles: distance to the nearest of many points.
  const cells = Math.round(size / 8);
  const pts = Array.from({ length: cells * cells }, (_, i) => [
    ((i % cells) + roll()) / cells,
    (Math.floor(i / cells) + roll()) / cells,
  ]);
  const pebble = new Float32Array(n);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const X = x / size;
    const Y = y / size;
    const cx = Math.floor(X * cells);
    const cy = Math.floor(Y * cells);
    let a = 9;
    let b = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pts[((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)];
      const dx = Math.abs(p[0] - X);
      const dy = Math.abs(p[1] - Y);
      const d = Math.hypot(Math.min(dx, 1 - dx), Math.min(dy, 1 - dy)) * cells;
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    pebble[y * size + x] = step(0, 0.42, b - a);
  }
  const soft = even(blur(white(), size, size, 9, true));
  const wide = even(blur(white(), size, size, 34, true));
  const fine = even(blur(white(), size, size, 1.1, true));
  const out = new Uint8ClampedArray(n * 4);
  const grain = blur(pebble, size, size, 0.8, true);
  for (let i = 0; i < n; i++) {
    out[i * 4] = clamp(0.36 + 0.3 * grain[i] + 0.05 * soft[i] + 0.025 * fine[i], 0, 1) * 255;
    out[i * 4 + 1] = clamp(0.4 + 0.13 * wide[i] + 0.1 * soft[i] + 0.05 * fine[i], 0, 1) * 255;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * Condensation up close: thousands of tiny lenses that never overlap much.
 * Alpha is the amount of fog at which each one is there.
 */
export function paintDroplets(size: number) {
  const roll = dice(23);
  const n = size * size;
  const height = new Float32Array(n);
  const sx = new Float32Array(n);
  const sy = new Float32Array(n);
  const when = new Float32Array(n).fill(1);
  const count = Math.round(n / 9);
  for (let k = 0; k < count; k++) {
    const r = 0.75 + 1.7 * roll() ** 4;
    const x0 = roll() * size;
    const y0 = roll() * size;
    const at = 0.15 + 0.72 * roll();
    const R = Math.ceil(r);
    const mid = (Math.floor(y0) % size) * size + (Math.floor(x0) % size);
    if (height[mid] > 0) continue;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = Math.floor(x0) + i;
      const Y = Math.floor(y0) + j;
      const dx = (X + 0.5 - x0) / r;
      const dy = (Y + 0.5 - y0) / r;
      const d = dx * dx + dy * dy;
      if (d >= 1) continue;
      const q = ((Y + size) % size) * size + ((X + size) % size);
      const z = Math.sqrt(1 - d);
      if (z <= height[q]) continue;
      height[q] = z;
      sx[q] = dx;
      sy[q] = dy;
      when[q] = at;
    }
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = (sx[i] * 0.5 + 0.5) * 255;
    out[i * 4 + 1] = (sy[i] * 0.5 + 0.5) * 255;
    out[i * 4 + 2] = height[i] * 255;
    out[i * 4 + 3] = when[i] * 255;
  }
  return out;
}

export function paintNoise(size: number) {
  const roll = dice(91);
  const n = size * size;
  const out = new Uint8ClampedArray(n * 4);
  [11, 4.5, 1.6, 0.6].forEach((sigma, c) => {
    const p = blur(Float32Array.from({ length: n }, () => roll()), size, size, sigma, true);
    const sorted = Float32Array.from(p).sort();
    const lo = sorted[Math.floor(n * 0.01)];
    const hi = sorted[Math.floor(n * 0.99)];
    for (let i = 0; i < n; i++) out[i * 4 + c] = clamp((p[i] - lo) / (hi - lo), 0, 1) * 255;
  });
  return out;
}

function sheet(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
}

function toCanvas(data: Uint8ClampedArray, w: number, h: number) {
  const { canvas, ctx } = sheet(w, h);
  const image = ctx.createImageData(w, h);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function toData(data: Uint8ClampedArray, w: number, h: number) {
  const image = new ImageData(w, h);
  image.data.set(data);
  return image;
}

export const TILE = { leather: 256, droplets: 512, noise: 128 };

/** All of them. `face` is FACE_SRC, loaded. */
export async function pictures(face: HTMLImageElement): Promise<Pictures> {
  const { w, h } = FACE;
  const { ctx } = sheet(w, h);
  ctx.drawImage(face, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const mask = paintMask(w, h, GLASS);
  const veiled = paintVeiled(rgba, mask.data, w, h);
  // The hub is still on screen: let it breathe between two pieces of work.
  const pause = () => new Promise((done) => setTimeout(done, 0));
  await pause();
  const leather = toCanvas(paintLeather(TILE.leather), TILE.leather, TILE.leather);
  await pause();
  return {
    face, mask, veiled, leather,
    droplets: toData(paintDroplets(TILE.droplets), TILE.droplets, TILE.droplets),
    noise: toData(paintNoise(TILE.noise), TILE.noise, TILE.noise),
  };
}
