/**
 * Every picture of the glass, behind one function: `pictures()`.
 *
 * They are stand-ins, drawn here in code from the hub picture and from noise.
 * To use real renders, return the loaded files from `pictures()` instead, with
 * the same sizes and the same meaning. Nothing else has to change.
 */

export type Pictures = {
  /** Her face, eyes open. Colour, sRGB, black around it. FACE says where it is. */
  open: TexImageSource & CanvasImageSource;
  /** The same picture with the eyes closed. */
  shut: TexImageSource & CanvasImageSource;
  /** `open`, far out of focus: what fog lets through. */
  veiled: TexImageSource & CanvasImageSource;
  /** Tile. Red: height. Green: how worn, so how pale. */
  leather: TexImageSource & CanvasImageSource;
  /** Tile of droplets. Red, green: slope. Blue: height. Alpha: when it appears. */
  droplets: ImageData;
  /** Tile. Four soft noises of different grain. */
  noise: ImageData;
};

/** The part of carsnew.png the face pictures show, in its own pixels. */
export const FACE = { x: 1101, y: 385, w: 400, h: 410 };
/** The middle of her face and its height, in the same pixels. */
export const FACE_CENTRE = { x: 1301, y: 590 };
export const FACE_HEIGHT = 300;

const OUT_W = 400;
const OUT_H = 410;
const PICTURE_W = 2127;
const PICTURE_H = 1619;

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
 * What the hub picture leaves in the dark around her: long hair parted in the
 * middle, a neck, the start of the shoulders. Hardly there, but without it her
 * face is an egg on black, a mask. With it she is somebody.
 */
function paintHair(w: number, h: number, u: number): Plane {
  const roll = dice(41);
  const strand = blur(Float32Array.from({ length: 512 }, () => roll()), 512, 1, 1.1, true);
  const lock = blur(Float32Array.from({ length: 512 }, () => roll()), 512, 1, 6, true);
  const pick = (p: Plane, v: number) => {
    const i = Math.floor(v);
    return p[i & 511] + (p[(i + 1) & 511] - p[i & 511]) * (v - i);
  };
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const Y = y / u + FACE.y;
    const down = clamp((Y - 418) / 330, 0, 1.2);
    // The outline of the head, then of the hair on the shoulders.
    const wide = Y < 418 ? 0 : 112 * Math.min(1, down * 2.6) ** 0.5 + 26 * step(0.45, 1.1, down);
    for (let x = 0; x < w; x++) {
      const X = x / u + FACE.x;
      const s = X - 1298 - 3 * Math.sin(Y / 60);
      const a = Math.abs(s) / Math.max(wide, 1);
      let v = 0;
      if (a < 1.12) {
        // Strands follow the outline, so one number across them is enough.
        const id = a * 58 + (s < 0 ? 240 : 0) + 1.6 * Math.sin(Y / 47 + a * 3);
        const crown = Math.exp(-(((Y - 505 + 60 * a * a) / 46) ** 2));
        const shine = 0.0016 + 0.0052 * crown + 0.0016 * step(620, 780, Y);
        const light = s < 0 ? 1.15 : 0.62;
        v = shine * light * (0.35 + 1.7 * (pick(strand, id * 4) - 0.32) + 1.5 * (pick(lock, id * 4) - 0.4));
        v = Math.max(0, v) * step(1.12, 0.8, a);
      }
      // A neck in the shadow of the chin, between the two falls of hair.
      const neck = step(56, 34, Math.abs(X - 1303) - 10 * step(770, 800, Y)) * step(728, 756, Y);
      v += (0.0105 * (1 - 0.25 * (X - 1303) / 40) * step(740, 800, Y) + 0.0035 - v) * neck;
      out[y * w + x] = v;
    }
  }
  return out;
}

/**
 * Her face from the hub picture: the reflection across it, the marks around
 * the mouth and the back of the chair are painted over, then all of it goes a
 * little out of focus. She is calm.
 */
export function paintFace(rgba: Uint8ClampedArray, w: number, h: number) {
  const n = w * h;
  const px = (x: number) => ((x - FACE.x) / FACE.w) * w;
  const py = (y: number) => ((y - FACE.y) / FACE.h) * h;
  const u = w / FACE.w;
  const light = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Green and blue only: red is where the marks are.
    light[i] = toLinear(rgba[i * 4 + 1] / 255) * 0.6 + toLinear(rgba[i * 4 + 2] / 255) * 0.4;
  }

  /** Well inside the face, away from the hair along its edges. */
  const core = (X: number, Y: number) => step(1, 0.74, Math.hypot((X - 1303) / 72, (Y - 622) / 96));

  const cheek = 0.031;
  const base = new Float32Array(n);
  const lips = new Float32Array(n);
  const hair = paintHair(w, h, u);
  for (let y = 0; y < h; y++) {
    const Y = y / u + FACE.y;
    for (let x = 0; x < w; x++) {
      const X = x / u + FACE.x;
      const i = y * w + x;
      // The painted half: a jaw, lit from the left like the rest of the face.
      const half = 66 * Math.max(0, 1 - Math.max(0, (Y - 604) / 146) ** 2.5) ** 0.5;
      const side = (X - 1301) / Math.max(half, 1);
      let skin = (half < 3 ? 0 : cheek) * step(1.02, 0.62, Math.abs(side)) * (0.92 - 0.2 * side);
      skin *= 1 - 0.45 * step(700, 752, Y);
      skin *= 1 - 0.3 * Math.exp(-(((X - 1303) / 17) ** 2) - ((Y - 716.5) / 3.4) ** 2);
      skin *= 1 - 0.22 * Math.exp(-(((X - 1303) / 5) ** 2) - ((Y - 690) / 7) ** 2);
      const bow = 703 - 1.1 * Math.cos((X - 1303) / 6) - ((X - 1303) / 22) ** 2 * 2.1;
      const mouth = step(27, 15, Math.abs(X - 1303)) * Math.exp(-(((Y - bow) / 5.8) ** 2));
      skin *= 1 - 0.36 * mouth;
      skin *= 1 - 0.5 * step(23, 15, Math.abs(X - 1303)) * Math.exp(-(((Y - bow) / 1.3) ** 2));
      lips[i] = mouth;

      // The real half fades into it below the cheekbones.
      const low = step(640, 682, Y + Math.abs(X - 1303) * 0.25);
      const inside = step(1.1, 0.9, Math.hypot((X - 1301) / 76, Math.min(0, Y - 600) / 168));
      // Shadows come up: blurred, a deep eye or nostril is a hole.
      const deep = Math.min(light[i], 0.026);
      const lifted = light[i] + (0.026 * (deep / 0.026) ** 0.5 - deep) * core(X, Y);
      const real = lifted * inside * step(0.003, 0.011, lifted);
      base[i] = Math.max(hair[i], real * (1 - low) + skin * low);
    }
  }
  // The seam reflected in the glass crosses under the eyes. Take it away.
  for (let x = 0; x < w; x++) {
    const X = x / u + FACE.x;
    const line = py(601 + (X - 1205) * 0.073);
    for (let k = -4; k <= 4; k++) {
      const y = Math.round(line + k);
      const t = (k + 5) / 10;
      const a = base[(Math.round(line) - 6) * w + x];
      const b = base[(Math.round(line) + 6) * w + x];
      base[y * w + x] = Math.min(base[y * w + x], a + (b - a) * t);
    }
  }

  // Lids: the skin of the brow comes down, and a line of lashes under it.
  const shut = Float32Array.from(base);
  for (const ex of [1268, 1340]) {
    for (let y = Math.floor(py(580)); y < py(612); y++) {
      const Y = y / u + FACE.y;
      for (let x = Math.floor(px(ex - 26)); x < px(ex + 26); x++) {
        const X = x / u + FACE.x;
        const i = y * w + x;
        const d = Math.hypot((X - ex) / 23, (Y - 596) / 12);
        const lid = 0.02 * (1 - 0.35 * ((X - ex) / 22) ** 2);
        const lash = Math.exp(-(((Y - (602 - 3.2 * ((X - ex) / 20) ** 2)) / 1.5) ** 2)) * step(22, 13, Math.abs(X - ex));
        shut[i] += (lid * (1 - 0.72 * lash) - shut[i]) * step(1, 0.55, d);
      }
    }
  }

  const near = 1.5 * u;
  const colour = (plane: Plane, sigma: number, gain: number) => {
    const l = blur(plane, w, h, sigma);
    const m = blur(lips, w, h, sigma);
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const X = ((i % w) + 0.5) / u + FACE.x;
      const Y = (Math.floor(i / w) + 0.5) / u + FACE.y;
      const edge = step(0, 60, Math.min(X - FACE.x, FACE.x + FACE.w - X, Y - FACE.y, FACE.y + FACE.h - Y));
      const v = l[i] * gain * edge;
      out[i * 4] = toSrgb(v * (0.85 + 0.22 * m[i]));
      out[i * 4 + 1] = toSrgb(v * (1 - 0.1 * m[i]));
      out[i * 4 + 2] = toSrgb(v * 1.12);
      out[i * 4 + 3] = 255;
    }
    return out;
  };
  return { open: colour(base, near, 5), shut: colour(shut, near, 5), veiled: colour(base, 15 * u, 5.6) };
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
  const count = Math.round(n / 17);
  for (let k = 0; k < count; k++) {
    const r = 0.9 + 2.6 * roll() ** 4;
    const x0 = roll() * size;
    const y0 = roll() * size;
    const at = 0.06 + 0.8 * roll();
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

/** All of them. `hub` is the hub picture, loaded at any size. */
export async function pictures(hub: HTMLImageElement): Promise<Pictures> {
  const { canvas, ctx } = sheet(OUT_W, OUT_H);
  const kx = hub.naturalWidth / PICTURE_W;
  const ky = hub.naturalHeight / PICTURE_H;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(hub, FACE.x * kx, FACE.y * ky, FACE.w * kx, FACE.h * ky, 0, 0, canvas.width, canvas.height);
  const face = paintFace(ctx.getImageData(0, 0, OUT_W, OUT_H).data, OUT_W, OUT_H);
  // The hub is still on screen: let it breathe between two pieces of work.
  const pause = () => new Promise((done) => setTimeout(done, 0));
  await pause();
  const leather = toCanvas(paintLeather(TILE.leather), TILE.leather, TILE.leather);
  await pause();
  return {
    open: toCanvas(face.open, OUT_W, OUT_H),
    shut: toCanvas(face.shut, OUT_W, OUT_H),
    veiled: toCanvas(face.veiled, OUT_W, OUT_H),
    leather,
    droplets: toData(paintDroplets(TILE.droplets), TILE.droplets, TILE.droplets),
    noise: toData(paintNoise(TILE.noise), TILE.noise, TILE.noise),
  };
}
