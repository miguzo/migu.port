/** The letters: what they say, where they hang, how they turn. */
import type { PictureRect } from "../types";
import { clamp, smooth } from "./motion";
import { look, project, type View } from "./view";

/** "top" writes from the room, "low" from the other side of the water. */
export type Hand = "top" | "low";

export type Sheet = {
  /** Lines as they are broken on the paper. */
  text: string[];
  hand: Hand;
  /** Which edge the fire took. */
  burnt?: "right" | "bottom";
  /** Width over height. */
  ratio: number;
  /** The depth at which it is best read, and from how far. */
  at: number;
  from: number;
  /** Where it is on the screen then: wide window, tall window. */
  wide: readonly [number, number];
  tall: readonly [number, number];
  /** Resting angles: pitch, yaw, roll, in radians. */
  rest: readonly [number, number, number];
};

export const SHEETS: Sheet[] = [
  {
    text: ["Your shoes are", "still by the door."],
    hand: "top", ratio: 1.34, at: 0.2, from: 0.78,
    wide: [0.655, 0.6], tall: [0.53, 0.42], rest: [0.75, -0.7, 0.16],
  },
  {
    text: ["Use a pencil.", "The water takes", "the ink."],
    hand: "low", ratio: 1.16, at: 0.36, from: 0.95,
    wide: [0.35, 0.55], tall: [0.44, 0.43], rest: [-0.6, 0.95, -0.22],
  },
  {
    text: ["I put your cup", "on the water.", "It went down slowly."],
    hand: "top", burnt: "right", ratio: 1.24, at: 0.5, from: 0.95,
    wide: [0.64, 0.63], tall: [0.57, 0.42], rest: [0.85, -0.75, 0.2],
  },
  {
    text: ["The cup came down.", "Not broken.", "Still warm."],
    hand: "low", burnt: "bottom", ratio: 1.12, at: 0.64, from: 0.95,
    wide: [0.38, 0.62], tall: [0.45, 0.44], rest: [-0.7, 0.85, -0.12],
  },
  {
    text: ["The floor was dry", "this morning.", "Don't do that again."],
    hand: "top", ratio: 1.26, at: 0.78, from: 0.95,
    wide: [0.62, 0.58], tall: [0.55, 0.42], rest: [0.6, -0.9, 0.18],
  },
];

/** How far a letter lets itself be taken along by somebody who reads it. */
const WAKE = 1.15;

export type Letter = {
  sheet: Sheet;
  /** 0 to 1: turned to the visitor. */
  face: number;
  /** Followed the visitor down by this much. */
  wake: number;
  x: number;
  y: number;
  h: number;
  w: number;
  /** Distance to the eye. */
  s: number;
  pitch: number;
  yaw: number;
  roll: number;
  alpha: number;
  /** Said once each time it turns. */
  turned: boolean;
  rustle: boolean;
};

export const makeLetters = (): Letter[] =>
  SHEETS.map((sheet) => ({
    sheet, face: 0, wake: 0, x: 0, y: 0, h: 0, w: 0, s: 0,
    pitch: 0, yaw: 0, roll: 0, alpha: 0, turned: false, rustle: false,
  }));

/**
 * One step for all of them. `px`, `py`: where the hand is, in CSS pixels.
 * `offered`: turn the first one without being asked, after a tap.
 * Returns how much is being read, 0 to 1.
 */
export function moveLetters(
  letters: Letter[], v: View, rect: PictureRect, dt: number, time: number,
  hand: { x: number; y: number }, offered: boolean, still: boolean,
) {
  let reading = 0;
  const reach = 0.31 * v.vh;
  // Only one letter turns at a time: the one closest to the hand.
  let best: Letter | null = null;
  let bestAway = reach;
  for (const l of letters) {
    if (l.s < l.sheet.from * 0.5 || l.s > l.sheet.from * 2.3) continue;
    const p = project(v, l.x, l.y, l.h);
    const away = Math.hypot(p.x - hand.x, p.y - hand.y);
    if (away < bestAway) { best = l; bestAway = away; }
  }
  if (offered) best = letters[0];

  letters.forEach((l, i) => {
    const { sheet } = l;
    const at = look(sheet.at, rect, v.vw, v.vh);
    const [sx, sy] = v.tall ? sheet.tall : sheet.wide;
    const chosen = l === best;
    l.w = ((v.tall ? 0.74 * v.vw : Math.min(0.41 * v.vh, 0.3 * v.vw)) / v.focal) * sheet.from;

    const h0 = at.far - sheet.from;
    if (chosen && v.far - (h0 + l.wake) > sheet.from) {
      l.wake = Math.min(WAKE, l.wake + Math.max(0, v.far - h0 - sheet.from - l.wake) * (1 - Math.exp(-dt * 2.4)) * 0.62);
    } else if (!chosen) l.wake *= Math.exp(-dt * 0.35);
    // Going back up, it must not come through the eye.
    l.h = h0 + Math.min(l.wake, Math.max(0, v.far - sheet.from * 0.92 - h0));
    l.s = v.far - l.h;

    // What is too close is pushed aside by the body going past it.
    const close = clamp((sheet.from - l.s) / sheet.from);
    const x0 = ((sx * v.vw - at.cx) / v.focal) * sheet.from;
    const y0 = ((sy * v.vh - at.cy) / v.focal) * sheet.from;
    const side = sheet.wide[0] < 0.5 ? -1 : 1;
    const sway = still ? 0 : 1;
    const t = time * 0.42 + i * 2.1;
    l.x = x0 + side * close * 0.62 + sway * 0.022 * Math.sin(t);
    l.y = y0 + close * 0.2 + sway * 0.018 * Math.sin(t * 0.83 + 1);
    l.alpha = smooth(0.24, 0.46, l.s) * v.under;

    const near = smooth(2.3, 1.2, l.s / sheet.from);
    const want = chosen ? 1 : 0.34 * near;
    // Paper in water: it starts late and does not stop at once.
    l.face += (want - l.face) * (1 - Math.exp(-dt / (chosen ? (still ? 0.3 : 0.62) : 1.5)));
    const off = 1 - smooth(0, 1, l.face);
    l.pitch = sheet.rest[0] * off + sway * (0.05 + 0.16 * off) * Math.sin(t * 1.1 + 0.6);
    l.yaw = sheet.rest[1] * off + sway * (0.06 + 0.2 * off) * Math.sin(t * 0.9);
    l.roll = sheet.rest[2] * (0.25 + 0.75 * off) + sway * 0.035 * Math.sin(t * 0.7 + 2);

    l.rustle = false;
    if (chosen && !l.turned && l.alpha > 0.5) l.turned = l.rustle = true;
    if (l.face < 0.36 && !chosen) l.turned = false;
    if (chosen) reading = l.face * near * l.alpha;
  });
  return reading;
}
