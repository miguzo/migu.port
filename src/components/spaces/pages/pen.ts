/**
 * The pen: a black liner, as in the notebook. Thin, a little unsure, thicker
 * and darker where the hand slows down, a dot where it rests, and nearly dry
 * where it runs. A line is kept as the way the hand went, not as a picture:
 * x, y, milliseconds since the point before, x, y, ... in fiftieths of a
 * millimetre and small whole numbers.
 */
export type Stroke = number[];

/** A page of the book: 14.8 by 21 cm. */
export const PAGE = { w: 7400, h: 10500 } as const;
/** Fiftieths of a millimetre: the nib, and what a slow hand adds. */
const NIB = 21;
const PRESS = 13;
/** Slower than this one presses, faster the ink thins. Units in a millisecond. */
const SLOW = 1.2;
const FAST = 14;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** The same line always looks the same. */
const noise = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Draws a stroke from its `from`th point on. Only the last bit has to be drawn
 * while the hand goes on. `k` is pixels for a unit.
 */
export function ink(ctx: CanvasRenderingContext2D, s: Stroke, k: number, from = 0) {
  const n = s.length / 3;
  const seed = s[0] * 0.37 + s[1] * 0.11;
  const x = (i: number) => s[i * 3];
  const y = (i: number) => s[i * 3 + 1];
  ctx.fillStyle = "#14161c";
  const dot = (px: number, py: number, r: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(px * k, py * k, Math.max(0.35, r * k), 0, 7);
    ctx.fill();
  };
  if (from === 0) dot(x(0), y(0), (NIB + PRESS * 0.9) / 2, 0.95);
  let was = NIB + PRESS * 0.6;
  const width = (i: number) => {
    const d = Math.hypot(x(i) - x(i - 1), y(i) - y(i - 1));
    const v = d / Math.max(1, s[i * 3 + 2]);
    const slow = 1 - clamp((v - SLOW) / (FAST - SLOW), 0, 1);
    return NIB * 0.72 + PRESS * slow * slow + NIB * 0.28 * slow;
  };
  // The width follows the hand a little late.
  for (let i = Math.max(1, from - 6); i < Math.max(1, from); i++) was += (width(i) - was) * 0.35;
  for (let i = Math.max(1, from); i < n; i++) {
    const wide = was + (width(i) - was) * 0.35;
    // A curve through the points, not corners.
    const [ax, ay] = [x(Math.max(0, i - 2)), y(Math.max(0, i - 2))];
    const [bx, by, cx, cy] = [x(i - 1), y(i - 1), x(i), y(i)];
    const [dx, dy] = [x(Math.min(n - 1, i + 1)), y(Math.min(n - 1, i + 1))];
    const long = Math.hypot(cx - bx, cy - by);
    const steps = Math.max(1, Math.ceil(long / (NIB * 0.22)));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      const g = seed + i * 3.1 + j * 0.7;
      const r = (was + (wide - was) * t) / 2;
      const thin = r < NIB * 0.42 ? 0.62 : 0.9;
      dot(
        at(ax, bx, cx, dx) + (noise(g) - 0.5) * 2.6, at(ay, by, cy, dy) + (noise(g + 9) - 0.5) * 2.6,
        r * (0.93 + 0.14 * noise(g + 5)), thin - 0.14 * noise(g + 3),
      );
    }
    was = wide;
  }
  ctx.globalAlpha = 1;
}
