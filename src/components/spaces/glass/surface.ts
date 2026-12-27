import { EYES, FACE_CENTRE } from "./standins";

export type Layout = {
  /** Window, CSS pixels. */
  w: number;
  h: number;
  /** The glass in the window. Everything written on it is in its own pixels. */
  pane: { x: number; y: number; w: number; h: number };
  radius: number;
  /** Middle of her face in the window, and window pixels per picture pixel. */
  face: { x: number; y: number; scale: number };
  /** A finger's width depends on the hand, not much on the screen. */
  finger: number;
  /** On the glass, in front of her eyes and of her mouth. */
  worn: { x: number; y: number }[];
  mouth: { x: number; y: number };
};

/**
 * Where the old glass ends up on the new one: the old point, times s, plus x, y.
 * `fog`: how white the part is that was not there before.
 */
export type Move = { x: number; y: number; s: number; fog: number };

/** One moment of breath: an ellipse, and how fast it fogs. */
export type Blow = {
  x: number; y: number; rx: number; ry: number; rate: number;
  /** Fogs around what is wiped and leaves it open. */
  gentle?: boolean;
};

/** Water standing on the glass or on its way down. `tail`: how far it is drawn out. */
export type Drop = { x: number; y: number; r: number; tail: number; seed: number };

/** One breath of hers in the cold: seconds since it began, how long it lasts. */
export type Puff = { age: number; length: number; strength: number; seed: number };

export type Corner = { x: number; y: number };

/**
 * Her breath, settled on her side of the glass. `wide`: 0 to 1, how far it has
 * spread. `on`: 1 to 0, how much of it has not dried yet.
 */
export type Settled = { x: number; y: number; r: number; wide: number; on: number };

export type Look = {
  /** Where the four corners of the glass are in the window, from top left, clockwise. */
  frame: Corner[];
  /** 0: the hub picture. 1: up against the glass. */
  far: number;
  /** Middle of her face, on the way, and her size. She is further than the glass. */
  face: { x: number; y: number; scale: number };
  puffs: Puff[];
  settled: Settled | null;
  /** The visitor's own fingertip, about to touch. */
  mine: { x: number; y: number; on: number };
  drops: Drop[];
  /** The leather answering a cursor. */
  warm: number;
};

/** One stroke: streaks of its own, and how far the hand has come in it. */
export type Stroke = { seed: number; ran: number };

/** What can happen to the glass. WebGL and canvas 2D both do all of it. */
export interface Surface {
  /**
   * `texels`: how fine the fog may be, only the picture on top is always sharp.
   * `move`: where what is on the glass goes, when the glass has another shape.
   */
  resize(layout: Layout, dpr: number, texels?: number, move?: Move): void;
  /** Lasts until the next step. */
  blow(b: Blow): void;
  /** A hand goes over it. It leaves a thin film in streaks. */
  wipe(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, stroke: Stroke): void;
  /** Water runs down. `full`: 0 to 1, how much of the fog it takes away. */
  run(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, full: number): void;
  step(dt: number): void;
  draw(look: Look): void;
  dispose(): void;
}

/** Where water ran the fog comes back after this long. What a finger wiped stays. */
export const RUN_S = 45;
export const MAX_DROPS = 320;
export const MAX_PUFFS = 3;

/** The opening in the desk, in the hub picture's own pixels. The chair hides its foot. */
export const OPENING: Corner[] = [{ x: 1183, y: 397 }, { x: 1489, y: 415 }, { x: 1460, y: 862 }, { x: 1174, y: 845 }];
const middle = (q: Corner[]) => ({ x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 });
export const extent = (q: Corner[]) => ({
  ...middle(q),
  w: (q[1].x - q[0].x + q[2].x - q[3].x) / 2,
  h: (q[3].y - q[0].y + q[2].y - q[1].y) / 2,
});
const HOLE = extent(OPENING);

/** Three rows of three: takes the unit square to these corners, and back. */
export function fromUnit([a, b, c, d]: Corner[]): number[] {
  const x1 = b.x - c.x, x2 = d.x - c.x, y1 = b.y - c.y, y2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const all = x1 * y2 - x2 * y1;
  const g = (sx * y2 - x2 * sy) / all;
  const h = (x1 * sy - sx * y1) / all;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
}
export function toUnit(corners: Corner[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = fromUnit(corners);
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The glass keeps the shape it has in the desk. On a tall screen it may be a little taller. */
const SHAPE = 0.676;
const TALLEST = 0.56;
/** She fills a little less of it than in the desk: the glass comes closer than she does. */
const BEHIND = 0.9;
const MOUTH = { x: 1304, y: 705 };

export function arrange(w: number, h: number): Layout {
  const min = Math.min(w, h);
  // Never thinner than a finger on two sides: the leather is the way out.
  const high = h - 2 * clamp(h * 0.07, 16, 76);
  const pw = Math.max(40, Math.min(w - 2 * 48, high * SHAPE));
  const ph = Math.max(40, Math.min(high, pw / TALLEST));
  const pane = { x: (w - pw) / 2, y: (h - ph) / 2, w: pw, h: ph };
  const scale = Math.min(pw / HOLE.w, ph / HOLE.h) * BEHIND;
  const face = { x: pane.x + pw / 2 + (FACE_CENTRE.x - HOLE.x) * scale, y: pane.y + ph / 2 + (FACE_CENTRE.y - HOLE.y) * scale, scale };
  const before = (e: Corner) => ({
    x: face.x + (e.x - FACE_CENTRE.x) * scale - pane.x,
    y: face.y + (e.y - FACE_CENTRE.y) * scale - pane.y,
  });
  return {
    w, h, pane,
    radius: clamp(pw * 0.07, 14, 38),
    face,
    finger: clamp(6.2 + min * 0.0042, 7.4, 10.5),
    worn: EYES.map(before),
    mouth: before(MOUTH),
  };
}

/**
 * From the hub picture (0) to the glass (1). The opening in the desk becomes
 * the glass, corner by corner. She stands behind it, so she grows a little
 * less: the same step, seen from one pair of eyes.
 */
export function approach(
  layout: Layout,
  picture: { left: number; top: number; width: number },
  pictureWidth: number,
  far: number
): Pick<Look, "frame" | "face"> {
  const { pane, face } = layout;
  const g1 = Math.max(pane.w / HOLE.w, pane.h / HOLE.h);
  const s1 = face.scale;
  const s0 = picture.width > 0 ? picture.width / pictureWidth : g1 / 4;
  const g = s0 * (g1 / s0) ** far;
  const kg = Math.abs(g1 - s0) < 1e-4 ? far : (g - s0) / (g1 - s0);

  const grows = s1 / s0;
  const all = g1 / s0;
  let s = s0 * grows ** far;
  if (grows > 1.001 && grows < all) {
    const behind = (1 - grows / all) / (grows - 1);
    s = (s0 * (1 + behind)) / (s0 / g + behind);
  }
  const kf = Math.abs(s1 - s0) < 1e-3 ? far : (s - s0) / (s1 - s0);

  const from = (p: Corner) => ({ x: picture.left + p.x * s0, y: picture.top + p.y * s0 });
  const f = from(FACE_CENTRE);
  return {
    frame: OPENING.map((o, i) => {
      const a = from(o);
      const x = pane.x + (i === 1 || i === 2 ? pane.w : 0);
      const y = pane.y + (i > 1 ? pane.h : 0);
      return { x: a.x + (x - a.x) * kg, y: a.y + (y - a.y) * kg };
    }),
    face: { x: f.x + (face.x - f.x) * kf, y: f.y + (face.y - f.y) * kf, scale: s },
  };
}
