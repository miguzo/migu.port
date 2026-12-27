/**
 * The plan of the cafeteria, in metres, and the eye that looks at it.
 *
 * x runs to the right, y up, z away from the visitor. The visitor looks
 * through a hole in the wall z = 0. The long window is in the wall z = ROOM.z.
 * The stand-ins are drawn from these numbers and the real scene is built from
 * them, so the two line up and one can replace the other.
 */
export type V3 = readonly [number, number, number];

export const ROOM = { x: 4.5, y: 3, z: 14 };

/** Level, straight ahead. 65 degrees wide in landscape. */
export const EYE: V3 = [0, 1.4, 0];

/**
 * What the pictures cover, as tangents of half angles, and their size. `see`
 * is the part the window may show, the rest is room to look around in.
 */
export type Frame = { hx: number; hy: number; w: number; h: number; see: { x: number; y: number } };
export const LANDSCAPE: Frame = { hx: 0.675, hy: 0.45, w: 2040, h: 1360, see: { x: 0.637, y: 0.42 } };
export const PORTRAIT: Frame = { hx: 0.27, hy: 0.54, w: 960, h: 1920, see: { x: 0.231, y: 0.5 } };

/** The window. The middle of its third pane is straight ahead. */
export const GLASS = { x0: -3.65, x1: 2.19, y0: 0.25, y1: 2.78, panes: 4 };

/** Rows of tubes, from the visitor to the window. Three fittings in each. */
export const ROWS = [2.4, 5.6, 8.8, 12];
export const FITTING = { x: [-2.8, 0, 2.8], y: 2.95, w: 1.5, d: 0.28 };

/** Ten folding tables, four round stools each: forty seats, and an aisle. */
export const TABLE = { w: 2.4, d: 0.75, y: 0.74, thick: 0.045 };
export const TABLES = [3.2, 5.2, 7.2, 9.2, 11.2].flatMap((z) => [
  { x: -2.05, z },
  { x: 2.05, z },
]);
export const STOOL = { r: 0.17, y: 0.45, dx: 0.6, dz: 0.62 };

/** The one tray, on the second table to the right, and what is left on it. */
export const TRAY = { x: 1.1, z: 5.14, w: 0.42, d: 0.32 };
export const JELLY = { x: 1.02, z: 5.12, r: 0.055, h: 0.075 };
/** The one chair. It faces the end of that table and has been pushed back. */
export const CHAIR = { x: 0.24, z: 5.3, turn: -22 };

export const MACHINE = { x0: 2.42, x1: 3.28, y1: 1.86, z0: 13.28 };
/** Its lit front, and the light it gives. */
export const PANEL = { x0: 2.5, x1: 3.0, y0: 0.72, y1: 1.74 };

/** Somebody, outside, exactly where the visitor's own reflection would be. */
export const PERSON = { x: 0, z: 14.9, tall: 1.58 };

/** What is painted of the outside, in tangents: left, right, bottom, top. */
export const OUTSIDE = { x0: -0.34, x1: 0.24, y0: -0.13, y1: 0.15, w: 1500, h: 724 };

/** Where the reflection of depth z appears: as far behind the glass. */
export const mirrored = (z: number) => 2 * ROOM.z - z;

/** World to tangents. y is up. */
export const project = ([x, y, z]: V3) => ({ x: (x - EYE[0]) / z, y: (y - EYE[1]) / z });

/** CSS pixels for a tangent of 1, so that the window is always covered. */
export const focal = (f: Frame, vw: number, vh: number) => Math.max(vw / 2 / f.see.x, vh / 2 / f.see.y);

export const frameFor = (vw: number, vh: number) => (vw < vh * 0.8 ? PORTRAIT : LANDSCAPE);
