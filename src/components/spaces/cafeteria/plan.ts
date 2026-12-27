/**
 * The lens and the two places of the eye, in metres. x runs to the right, y
 * up, z away from the torn wall, which is z = 0.
 */
export type V3 = readonly [number, number, number];

/** Behind the hole, and at the table. */
export type Eyes = readonly [V3, V3];
/** What the pictures come with counts more. This is for when they say nothing. */
export const EYES: Eyes = [[0, 0.95, 0.15], [-0.05, 0.87, 4.63]];
/** The middle of the red sign. */
export const SIGN: V3 = [8.35, 2.62, 14.92];
/** The dark doorway under it: left, right, top, and the wall it is in. */
const DOOR = { left: 7.55, right: 9.15, top: 2.3, z: 14.92 };
export const DOORWAY: readonly [V3, V3] = [[DOOR.left, DOOR.top, DOOR.z], [DOOR.right, 0, DOOR.z]];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Where the eye is in the film, 0 to 1. Only the sign needs to know. */
export function eyeAt([a, b]: Eyes, t: number): V3 {
  const go = smooth(0, 0.92, t);
  const down = smooth(0.22, 1, t);
  return [
    a[0] + (b[0] - a[0]) * go,
    a[1] + (b[1] - a[1]) * down,
    a[2] + (b[2] - a[2]) * go,
  ];
}

/** 86 degrees wide, 6 by 5. */
const HX = Math.tan((43 * Math.PI) / 180);
const HY = (HX * 5) / 6;

/**
 * What the flat pictures cover, as tangents of half angles. `see` is the part
 * a window may show. `rest` is where the head turns by itself once seated: a
 * narrow window would show the seats and hardly any of the table.
 */
export type Frame = { hx: number; hy: number; see: { x: number; y: number }; rest: number; suffix: string };
export const WIDE: Frame = { hx: HX, hy: HY, see: { x: 0.767, y: 0.74 }, rest: 0, suffix: "" };
export const TALL: Frame = {
  hx: (HX * 828) / 1680, hy: HY, see: { x: 0.455, y: 0.74 }, rest: (-14 * Math.PI) / 180, suffix: "-tall",
};

export const frameFor = (vw: number, vh: number) => (vw < vh * 0.62 ? TALL : WIDE);

/** CSS pixels for a tangent of 1, so that the window is always covered. */
export const focal = (f: Frame, vw: number, vh: number) => Math.max(vw / 2 / f.see.x, vh / 2 / f.see.y);

/** What the round picture covers, in radians each way. */
export const ROUND = { yaw: (105 * Math.PI) / 180, pitch: (50 * Math.PI) / 180 };
/** From here on it is behind the torn paper. */
export const EDGE = (99 * Math.PI) / 180;

/**
 * The slice of the room behind the strip in the hub: picture pixels around the
 * middle of the tear, and how much of the room they show. Keep these the same
 * as in the script that packs the pictures.
 */
export const SLIT = { w: 150, h: 350, tangent: 0.19 / 150, up: -0.04, glare: 0.35 };

/** How far one can turn: until a little of the paper has come in from the side. */
export function limits(f: number, vw: number, vh: number) {
  const band = Math.max(72, vw * 0.09);
  return {
    yaw: EDGE - Math.atan((vw / 2 - band) / f),
    pitch: clamp(ROUND.pitch - 0.02 - Math.atan(vh / 2 / f), 0.05, 0.4),
  };
}

/** How far the eye can look around from the hole, in tangents. */
export const spare = (f: Frame, k: number, vw: number, vh: number) => ({
  x: Math.max(0, f.hx - vw / 2 / k),
  y: Math.max(0, f.hy - vh / 2 / k),
});

/** Where a point of the room is on the window, in CSS pixels from its middle. */
export function onWindow(p: V3, eye: V3, yaw: number, pitch: number, f: number) {
  const x = p[0] - eye[0];
  const y = p[1] - eye[1];
  const z = p[2] - eye[2];
  const ahead = z * Math.cos(yaw) + x * Math.sin(yaw);
  const depth = ahead * Math.cos(pitch) + y * Math.sin(pitch);
  if (depth < 0.1) return null;
  return {
    x: ((x * Math.cos(yaw) - z * Math.sin(yaw)) / depth) * f,
    y: (-(y * Math.cos(pitch) - ahead * Math.sin(pitch)) / depth) * f,
  };
}

/** The angle around the eye that a pixel looks at, 0 towards the tables. */
export const around = (x: number, y: number, yaw: number, pitch: number, f: number) =>
  Math.atan2(x / f, Math.cos(pitch) + (y / f) * Math.sin(pitch)) + yaw;
