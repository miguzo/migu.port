/**
 * Where everything is, for one depth. The camera looks straight up at the
 * surface. World units: the hub picture is HUB wide, in the plane z = 0, with
 * the middle of the pool at the origin. x goes right, y goes down the screen,
 * and `h` is the distance under the surface.
 */
import { PICTURE_H, PICTURE_W, POOL } from "@/components/hub/geometry";
import type { PictureRect } from "../types";
import { CROSS, mix, smooth } from "./motion";

export const HUB = 1.5;
export const HUB_RATIO = PICTURE_H / PICTURE_W;
/** How far under the surface the bottom is. */
const BOTTOM = 5.7;

const xs = POOL.map((p) => p[0] / PICTURE_W);
const ys = POOL.map((p) => p[1] / PICTURE_W);
/** The pool in hub widths, from the picture's top left corner. */
export const POOL_BOX = {
  l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys),
};
export const POOL_MID = { x: (POOL_BOX.l + POOL_BOX.r) / 2, y: (POOL_BOX.t + POOL_BOX.b) / 2 };

export type View = {
  vw: number;
  vh: number;
  tall: boolean;
  /** Focal length, CSS pixels. */
  focal: number;
  /** The point straight above the visitor, CSS pixels. */
  cx: number;
  cy: number;
  /** The middle of the pool on the screen, and the width of the hub picture. */
  x: number;
  y: number;
  hub: number;
  /** Distance to the surface. */
  far: number;
  /** Sideways position of the visitor. */
  ex: number;
  ey: number;
  /** The line of the water on the screen. Under it, one is under. */
  line: number;
  /** 0 to 1 once through. */
  under: number;
};

/** The size of the picture at the moment one goes through it. */
function through(rect: PictureRect, vw: number, vh: number) {
  const cover = Math.max((1.15 * vw) / (POOL_BOX.r - POOL_BOX.l), (1.15 * vh) / (POOL_BOX.b - POOL_BOX.t));
  return Math.max(rect.width * 1.5, Math.min(cover, rect.width * (vw < vh ? 5 : 3.6)));
}

export function look(d: number, rect: PictureRect, vw: number, vh: number, ex = 0, ey = 0): View {
  const tall = vw < vh * 0.85;
  const focal = (vh + Math.min(vw, vh)) / 2;
  const big = through(rect, vw, vh);
  const near = (focal * HUB) / big;
  const t = Math.min(1, d / CROSS);
  let hub: number;
  if (d < CROSS) {
    // Leaning in: slow, then all at once, then the water stops you.
    const e = t * t * (3 - 2 * t);
    hub = rect.width * (big / rect.width) ** e;
  } else {
    hub = (focal * HUB) / (near + ((d - CROSS) / (1 - CROSS)) ** 1.08 * (BOTTOM - near));
  }
  const far = (focal * HUB) / hub;

  const settle = smooth(CROSS, 0.24, d);
  const bow = smooth(0.8, 1, d);
  const cx = vw / 2;
  const cy = vh * mix(mix(0.5, tall ? 0.21 : 0.36, settle), tall ? 0.12 : 0.17, bow);
  const drift = smooth(CROSS * 0.8, 0.2, d);
  const e = smooth(0, 0.9, t);
  const mx = rect.left + POOL_MID.x * rect.width;
  const my = rect.top + POOL_MID.y * rect.width;
  return {
    vw, vh, tall, focal, cx, cy, hub, far,
    ex: ex * drift,
    ey: ey * drift,
    x: mix(mx, cx, e) - (ex * drift * focal) / far,
    y: mix(my, cy, e) - (ey * drift * focal) / far,
    line: vh * mix(1.12, -0.12, smooth(0.34, 0.92, t)),
    under: smooth(0.6, 1.5, d / CROSS),
  };
}

/** A point of the world on the screen. `s` is its distance to the eye. */
export function project(v: View, x: number, y: number, h: number) {
  const s = v.far - h;
  const k = v.focal / Math.max(s, 0.01);
  return { x: v.cx + (x - v.ex) * k, y: v.cy + (y - v.ey) * k, s, k };
}
