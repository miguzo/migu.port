/**
 * The hole the visitor looks through: the tear in the hub's wall, which grows
 * until its paper is a frame around the window.
 *
 * Both outlines become distance fields, so the shader can turn one into the
 * other without ever showing two edges at once.
 */
import { FLAP, PICTURE_W } from "@/components/hub/geometry";

export type Point = readonly [number, number];

/** The middle of the tear, in pixels of the hub picture. */
export const TEAR = { x: 118, y: 1203 };
/** What the first field covers, in picture pixels from there, each way. */
export const TEAR_REACH = { x: 150, y: 260 };

/** On a phone the band under the hands is never thinner than this. */
const BAND_PX = 88;

const smooth = (t: number) => t * t * (3 - 2 * t);
const hash = (n: number, seed: number) => {
  const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Noise around a loop of `n` steps, -1 to 1. */
const around = (u: number, n: number, seed: number) => {
  const x = u * n;
  const i = Math.floor(x);
  const a = hash(i % n, seed);
  const b = hash((i + 1) % n, seed);
  return (a + (b - a) * smooth(x - i)) * 2 - 1;
};

/** The torn frame, in CSS pixels. Always the same tear, at any size. */
export function frameOutline(vw: number, vh: number): Point[] {
  const tall = vw < vh * 0.8;
  const side = tall ? 25 : Math.max(26, vw * 0.056);
  const top = tall ? Math.max(40, vh * 0.062) : Math.max(24, vh * 0.075);
  const rough = tall ? 11 : Math.max(9, Math.min(22, vh * 0.024));
  const bottom = Math.max(BAND_PX + rough * 1.25, vh * (tall ? 0.13 : 0.135));
  const x0 = side;
  const x1 = vw - side;
  const y0 = top;
  const y1 = vh - bottom;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const n = 260;
  return Array.from({ length: n }, (_, i) => {
    const u = i / n;
    const a = u * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Nearly a rectangle, with corners no hand would tear square.
    const x = cx + Math.sign(c) * Math.abs(c) ** 0.27 * (x1 - x0) * 0.5;
    const y = cy + Math.sign(s) * Math.abs(s) ** 0.27 * (y1 - y0) * 0.5;
    const tooth = around(u, 23, 5);
    const tear = 0.6 * around(u, 11, 1) + 0.34 * around(u, 37, 2) + 0.2 * around(u, 97, 3) - 0.5 * tooth ** 2;
    // It pulls towards the middle of the hole, or away from it.
    const l = Math.hypot(x - cx, y - cy);
    const m = Math.min(x1 - x0, y1 - y0) / 2;
    const px = (x - cx) / Math.max(1, l);
    const py = (y - cy) / Math.max(1, l);
    const k = tear * rough * Math.min(1.5, l / m);
    return [x + px * k, y + py * k] as const;
  });
}

/** For clip-path: everything around the hole. The browser does the rest. */
export const paperPath = (outline: Point[], vw: number, vh: number) =>
  `path(evenodd, "M0 0H${vw}V${vh}H0Z M${outline.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z")`;

export type Field = { data: Float32Array; w: number; h: number };

/** Distance to an outline over a box, negative inside it. */
function field(outline: readonly Point[], x0: number, y0: number, x1: number, y1: number, w: number, h: number): Field {
  const data = new Float32Array(w * h);
  const n = outline.length;
  for (let j = 0; j < h; j++) {
    const y = y0 + ((j + 0.5) / h) * (y1 - y0);
    for (let i = 0; i < w; i++) {
      const x = x0 + ((i + 0.5) / w) * (x1 - x0);
      let best = Infinity;
      let inside = false;
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const ax = outline[a][0];
        const ay = outline[a][1];
        const ex = outline[b][0] - ax;
        const ey = outline[b][1] - ay;
        const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
        const dx = x - ax - ex * t;
        const dy = y - ay - ey * t;
        best = Math.min(best, dx * dx + dy * dy);
        if (ay > y !== outline[b][1] > y && x < (ex * (y - ay)) / ey + ax) inside = !inside;
      }
      data[j * w + i] = (inside ? -1 : 1) * Math.sqrt(best);
    }
  }
  return { data, w, h };
}

/** The tear in the wall. In picture pixels. */
export const tearField = () =>
  field(
    FLAP, TEAR.x - TEAR_REACH.x, TEAR.y - TEAR_REACH.y, TEAR.x + TEAR_REACH.x, TEAR.y + TEAR_REACH.y, 150, 260
  );

/** The frame. In CSS pixels, over the whole window. */
export function frameField(outline: Point[], vw: number, vh: number) {
  const cell = Math.max(5, Math.max(vw, vh) / 190);
  return field(outline, 0, 0, vw, vh, Math.ceil(vw / cell), Math.ceil(vh / cell));
}

/** Half as wide as the tear, in picture pixels, and a little more. */
const SHUT = 34;

/**
 * Where the hole is and how much larger than on the wall, on the way in.
 * `rolled`: the hub has opened the strip. Otherwise the hole opens by itself.
 */
export function approach(
  p: number, r: { left: number; top: number; width: number }, vw: number, vh: number, rolled: boolean
) {
  const from = (r.width || vw) / PICTURE_W;
  const near = Math.min(9.5, Math.max(5.2, vw / 155));
  const step = (a: number, b: number) => smooth(Math.min(1, Math.max(0, (p - a) / (b - a))));
  // The head turns to the hole first, and then the body follows.
  const turn = step(0, 0.62);
  return {
    x: r.left + TEAR.x * from + (vw / 2 - r.left - TEAR.x * from) * turn,
    y: r.top + TEAR.y * from + (vh / 2 - r.top - TEAR.y * from) * turn,
    /** CSS pixels for one pixel of the hub picture, now and at the end. */
    k: from * (near / from) ** step(0, 0.96),
    near,
    /** Picture pixels by which the tear is still closed. */
    shut: rolled ? 0 : SHUT * (1 - step(0, 0.2)),
    /** 0: the tear in the wall. 1: the frame. */
    open: step(0.4, 1),
    /** The picture of the wall becomes paper one can touch. */
    close: step(0.12, 0.46),
    /** Coming from a dark room, the light behind is only light at first. */
    dazzle: 1 - step(0.26, 0.86),
  };
}

export type Approach = ReturnType<typeof approach>;

/** Tileable noise, four kinds, for fibres and tears. */
export function noise(size = 256) {
  const out = new Uint8Array(size * size * 4);
  const layer = (channel: number, cx: number, cy: number, octaves: number, seed: number) => {
    const v = new Float32Array(size * size);
    for (let o = 0, amp = 1; o < octaves; o++, amp *= 0.55) {
      const nx = cx << o;
      const ny = cy << o;
      const grid = Float32Array.from({ length: nx * ny }, (_, i) => hash(i, seed + o * 7.3));
      for (let j = 0; j < size; j++) {
        const y = (j / size) * ny;
        const y0 = Math.floor(y);
        const fy = smooth(y - y0);
        const y1 = ((y0 + 1) % ny) * nx;
        for (let i = 0; i < size; i++) {
          const x = (i / size) * nx;
          const x0 = Math.floor(x);
          const fx = smooth(x - x0);
          const x1 = (x0 + 1) % nx;
          const a = grid[y0 * nx + x0] * (1 - fx) + grid[y0 * nx + x1] * fx;
          const b = grid[y1 + x0] * (1 - fx) + grid[y1 + x1] * fx;
          v[j * size + i] += amp * (a * (1 - fy) + b * fy);
        }
      }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of v) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    for (let i = 0; i < v.length; i++) out[i * 4 + channel] = ((v[i] - lo) / (hi - lo)) * 255;
  };
  layer(0, 4, 4, 5, 1);
  layer(1, 8, 8, 4, 2);
  layer(2, 32, 32, 3, 3);
  layer(3, 6, 48, 3, 4);
  return { data: out, size };
}
