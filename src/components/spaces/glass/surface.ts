import { FACE_CENTRE, FACE_HEIGHT } from "./standins";

/** The visitor's side of the glass, and hers. */
export type Side = "mine" | "hers";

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
};

/** Where the old glass ends up on the new one: the old point, times s, plus x, y. */
export type Move = { x: number; y: number; s: number };

/** One moment of breath on one side: an ellipse, and how fast it fogs. */
export type Blow = {
  side: Side; x: number; y: number; rx: number; ry: number; rate: number;
  /** Fogs around what is written and leaves it open. */
  gentle?: boolean;
};

/** A drop on its way down, drawn at full sharpness. */
export type Drop = { x: number; y: number; r: number; tail: number };

export type Look = {
  /** The hub picture in the window: left, top, window pixels per picture pixel. */
  hub: { x: number; y: number; scale: number };
  /** 0: the hub picture. 1: up against the glass. */
  close: number;
  /** Where the middle of her face is, on the way, and the zoom left to do. */
  at: { x: number; y: number; zoom: number };
  /** Offset of what is behind the glass, CSS pixels. */
  shift: { x: number; y: number };
  /** Her own small movements, CSS pixels, and her chest, 0 to 1. */
  lean: { x: number; y: number };
  chest: number;
  /** 0 open, 1 shut. */
  lids: number;
  /** Her fingertip against the glass. */
  tip: { x: number; y: number; on: number };
  /** The visitor's own fingertip, about to touch. */
  mine: { x: number; y: number; on: number };
  drops: Drop[];
  /** The leather answering a cursor. */
  warm: number;
};

/** What can happen to the glass. WebGL and canvas 2D both do all of it. */
export interface Surface {
  /**
   * `texels`: how fine the fog may be, only the picture on top is always sharp.
   * `move`: where what was written goes, when the glass has another shape.
   */
  resize(layout: Layout, dpr: number, texels?: number, move?: Move): void;
  /** Lasts until the next step. */
  blow(b: Blow): void;
  /** Her warm hand and breath dry the visitor's side, inside this ellipse. */
  dry(b: Omit<Blow, "side">): void;
  mark(side: Side, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): void;
  bead(x: number, y: number, r: number): void;
  step(dt: number): void;
  draw(look: Look): void;
  dispose(): void;
}

/** Fog is gone after about this long. Its edges go first. */
export const FOG_S = 25;
export const MAX_DROPS = 6;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function arrange(w: number, h: number): Layout {
  const min = Math.min(w, h);
  // Never thinner than a finger: the leather is the way out.
  const edge = clamp(min * 0.125, 48, 118);
  const side = w > h ? Math.max(edge, w * 0.095) : edge;
  const top = h > w ? Math.max(edge, h * 0.066) : edge;
  const pane = { x: side, y: top, w: Math.max(40, w - 2 * side), h: Math.max(40, h - 2 * top) };
  // On a tall window she stands further back, or her hair would not be seen.
  const tall = Math.min(pane.h * 0.86, pane.w * 1.55);
  return {
    w, h, pane,
    radius: clamp(min * 0.05, 18, 38),
    face: { x: pane.x + pane.w / 2, y: pane.y + pane.h * 0.5, scale: tall / FACE_HEIGHT },
    finger: clamp(6.2 + min * 0.0042, 7.4, 10.5),
  };
}

/** From the hub picture (0) to the glass (1), around her face. */
export function approach(
  layout: Layout,
  picture: { left: number; top: number; width: number },
  pictureWidth: number,
  far: number
) {
  const s1 = layout.face.scale;
  const s0 = picture.width > 0 ? picture.width / pictureWidth : s1 / 4;
  const scale = s0 * (s1 / s0) ** far;
  const k = Math.abs(s1 - s0) < 1e-4 ? far : (scale - s0) / (s1 - s0);
  const x0 = picture.left + FACE_CENTRE.x * s0;
  const y0 = picture.top + FACE_CENTRE.y * s0;
  const x = x0 + (layout.face.x - x0) * k;
  const y = y0 + (layout.face.y - y0) * k;
  return {
    hub: { x: x - FACE_CENTRE.x * scale, y: y - FACE_CENTRE.y * scale, scale },
    at: { x, y, zoom: scale / s1 },
  };
}
