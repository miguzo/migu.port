/**
 * Where everything is, for one depth. The eye looks straight up.
 *
 * Two planes: the surface of the water with the hole in it, and the room some
 * way behind. Just under the surface the hole is wider than the window and the
 * room fills it. Going down, the hole closes around the room.
 *
 * World units: the pool is 1 wide. The origin is the middle of its big lobe,
 * which is where one goes in. x goes right, y goes down the screen.
 */
import { PICTURE_H, PICTURE_W, POOL } from "@/components/hub/geometry";
import type { PictureRect } from "../types";
import { CROSS, mix, smooth } from "./motion";

export const HUB_RATIO = PICTURE_H / PICTURE_W;

/** The way in, in picture pixels, and how many of them make one unit. */
export const MIDDLE = { x: 1240, y: 1200 };
export const UNIT = 732;
/** The floor of the picture is foreshortened. From below it is not. */
export const STRETCH = 1.25;

/**
 * The hole, in world units. The outline in the picture goes round what stands
 * in front of the water, the leg of the desk and the chair. From below there
 * is only water there.
 */
const HIDDEN: readonly (readonly [number, number])[] = [[1200, 890], [1330, 925], [1450, 990]];
const TOP_LEFT = POOL.findIndex(([x]) => x === 1089) + 1;
const TOP_RIGHT = POOL.findIndex(([x]) => x === 1512);
export const HOLE = [...POOL.slice(0, TOP_LEFT), ...HIDDEN, ...POOL.slice(TOP_RIGHT)]
  .map(([x, y]) => [(x - MIDDLE.x) / UNIT, ((y - MIDDLE.y) / UNIT) * STRETCH] as const);

/** How wide the room is, how far behind the surface, and its middle. */
const ROOM_W = 1.85;
const ROOM_BEHIND = 0.6;
/** The point of the picture that is straight above: the small television. */
export const ABOVE = { u: 0.462, v: 0.52 };

const NEAR = 0.18;
const BOTTOM = 10.5;

export type View = {
  /** The hub picture seen from the room: left, top, width, CSS pixels. */
  picture: { x: number; y: number; w: number };
  /** The hole: its origin on the screen, and pixels for one unit. */
  hole: { x: number; y: number; k: number };
  /** The room behind it: where ABOVE is on the screen, and the picture's width. */
  room: { x: number; y: number; w: number };
  roll: number;
  /** The line of the water on the screen. Under it, one is under. */
  line: number;
  /** Distance to the surface, world units. */
  far: number;
};

export function look(d: number, rect: PictureRect, vw: number, vh: number, ex = 0, ey = 0): View {
  const tall = vw < vh * 0.85;
  const focal = (vh + Math.min(vw, vh)) / 2;
  const t = Math.min(1, d / CROSS);

  // Leaning in: slow, then all at once, then the water is there.
  const big = Math.min((1.2 * vw) / (UNIT / PICTURE_W), rect.width * (vw < vh ? 4.6 : 3));
  const w = rect.width * (Math.max(big, rect.width) / rect.width) ** (t ** 1.5);
  const mx = rect.left + (MIDDLE.x / PICTURE_W) * rect.width;
  const my = rect.top + (MIDDLE.y / PICTURE_W) * rect.width;
  const px = mix(mx, vw / 2, smooth(0, 0.95, t));
  const py = mix(my, vh * 0.56, smooth(0, 0.95, t));

  const u = Math.max(0, (d - CROSS) / (1 - CROSS));
  const far = NEAR * (0.7 + 0.3 * t) + (BOTTOM - NEAR) * u ** 1.55;
  // The body turns on its back, then lies there: the hole goes up the screen.
  const x = vw / 2;
  const y = vh * mix(mix(0.5, tall ? 0.36 : 0.42, smooth(CROSS, 0.35, d)), tall ? 0.27 : 0.31, smooth(0.35, 1, d));
  const drift = smooth(CROSS * 0.8, 0.25, d);
  const sx = ex * drift;
  const sy = ey * drift;
  // Swaying moves the hole more than what is behind it.
  const near = Math.min(1, 0.9 / (far + 0.6));
  return {
    picture: { x: px - (MIDDLE.x / PICTURE_W) * w, y: py - (MIDDLE.y / PICTURE_W) * w, w },
    hole: { x: x - sx * (0.45 + near), y: y - sy * (0.45 + near), k: focal / far },
    room: { x: x - sx * 0.45, y: y - sy * 0.45, w: (ROOM_W * focal) / (far + ROOM_BEHIND) },
    roll: 0.2 * smooth(0.12, 1, d) + sx * 0.0004,
    line: vh * mix(1.12, -0.14, smooth(0.42, 1, t)),
    far,
  };
}
