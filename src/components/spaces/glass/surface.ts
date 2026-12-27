import { EYES, FACE_CENTRE, FACE_HEIGHT } from "./standins";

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
  /** On the glass, in front of her eyes. */
  worn: { x: number; y: number }[];
};

/** Where the old glass ends up on the new one: the old point, times s, plus x, y. */
export type Move = { x: number; y: number; s: number };

/** One moment of breath: an ellipse, and how fast it fogs. */
export type Blow = {
  x: number; y: number; rx: number; ry: number; rate: number;
  /** Fogs around what is written and leaves it open. */
  gentle?: boolean;
};

/** Water standing on the glass or on its way down. `tail`: how far it is drawn out. */
export type Drop = { x: number; y: number; r: number; tail: number; seed: number };

/** One breath of hers in the cold: seconds since it began, how long it lasts. */
export type Puff = { age: number; length: number; strength: number; seed: number };

export type Look = {
  /** The hub picture in the window: left, top, window pixels per picture pixel. */
  hub: { x: number; y: number; scale: number };
  /** 0: the hub picture. 1: up against the glass. */
  far: number;
  /** Middle of the glass, on the way, and the zoom left to do. */
  at: { x: number; y: number; zoom: number };
  /** Middle of her face, on the way, and her size. She is further than the glass. */
  face: { x: number; y: number; scale: number };
  puffs: Puff[];
  /** The visitor's own fingertip, about to touch. */
  mine: { x: number; y: number; on: number };
  drops: Drop[];
  /** The leather answering a cursor. */
  warm: number;
};

/** What clears the fog: a finger, or water running through it. */
export type Mark = "finger" | "run";

/** What can happen to the glass. WebGL and canvas 2D both do all of it. */
export interface Surface {
  /**
   * `texels`: how fine the fog may be, only the picture on top is always sharp.
   * `move`: where what is on the glass goes, when the glass has another shape.
   */
  resize(layout: Layout, dpr: number, texels?: number, move?: Move): void;
  /** Lasts until the next step. */
  blow(b: Blow): void;
  /** A hand close to the glass keeps the fog around it from drying. */
  keep(x: number, y: number, r: number): void;
  /** `full`: 0 to 1, how much of the fog a run takes away. */
  mark(by: Mark, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, full?: number): void;
  step(dt: number): void;
  draw(look: Look): void;
  dispose(): void;
}

/** Fog lasts about this long. From the first third on it dries, at this pace at the end. */
export const HOLD_S = 23;
export const DRY_S = 9;
/** What a finger wiped has closed again after this long. */
export const CLOSE_S = 10;
/** Where water ran stays clear longer than that. */
export const RUN_S = 24;
export const MAX_DROPS = 320;
export const MAX_PUFFS = 3;
/** Where somebody breathed before, in parts of a wide and of a tall glass. */
export const OLD_BREATH = { wide: { x: 0.27, y: 0.58 }, tall: { x: 0.38, y: 0.2 } };

/** The opening in the desk, in the hub picture's own pixels. */
export const OPENING = { x: 1332, y: 625, w: 305, h: 451 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function arrange(w: number, h: number, dpr = 1): Layout {
  const min = Math.min(w, h);
  // Never thinner than a finger: the leather is the way out.
  const edge = clamp(min * 0.125, 48, 118);
  const side = w > h ? Math.max(edge, w * 0.095) : edge;
  const top = h > w ? Math.max(edge, h * 0.066) : edge;
  const pane = { x: side, y: top, w: Math.max(40, w - 2 * side), h: Math.max(40, h - 2 * top) };
  // Not much larger than in a hub picture that fills the window: one
  // comes closer to the glass, not to her. Her own pixels are few, so there is
  // a limit that depends on the screen's.
  const fills = Math.max(w / 2127, h / 1619);
  const scale = Math.min(fills * 1.4, (dpr > 2 ? 2 : 1.6) / dpr, (pane.h * 0.56) / FACE_HEIGHT);
  // Below the middle: people write in the middle, and water runs down from there.
  const face = { x: pane.x + pane.w / 2, y: pane.y + pane.h * (h > w ? 0.575 : 0.65), scale };
  return {
    w, h, pane,
    radius: clamp(min * 0.05, 18, 38),
    face,
    finger: clamp(6.2 + min * 0.0042, 7.4, 10.5),
    worn: EYES.map((e) => ({
      x: face.x + (e.x - FACE_CENTRE.x) * scale - pane.x,
      y: face.y + (e.y - FACE_CENTRE.y) * scale - pane.y,
    })),
  };
}

/**
 * From the hub picture (0) to the glass (1). The glass comes close. She stands
 * behind it, so she grows much less: the same step, seen from one pair of eyes.
 */
export function approach(
  layout: Layout,
  picture: { left: number; top: number; width: number },
  pictureWidth: number,
  far: number
): Pick<Look, "hub" | "at" | "face"> {
  const { pane, face } = layout;
  const g1 = Math.max(pane.w / OPENING.w, pane.h / OPENING.h);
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

  const from = (p: { x: number; y: number }) => ({ x: picture.left + p.x * s0, y: picture.top + p.y * s0 });
  const o = from(OPENING);
  const f = from(FACE_CENTRE);
  const x = o.x + (pane.x + pane.w / 2 - o.x) * kg;
  const y = o.y + (pane.y + pane.h / 2 - o.y) * kg;
  return {
    hub: { x: x - OPENING.x * g, y: y - OPENING.y * g, scale: g },
    at: { x, y, zoom: g / g1 },
    face: { x: f.x + (face.x - f.x) * kf, y: f.y + (face.y - f.y) * kf, scale: s },
  };
}
