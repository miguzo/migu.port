/**
 * The last window: where one stands in front of it, and what can be touched
 * from there. All of it comes with the pictures, in room.json.
 */
import { ROUND, type V3 } from "./plan";

export type Stop = {
  eye: V3;
  /** Where one looks on arriving, in radians, minus is left. */
  rest: number;
  /** And where one looks once the light is out. */
  field?: number;
  /** The plate on the wall: its middle, and half its width and height. */
  plate: { at: V3; half: readonly [number, number] };
  /** The far house: left, right, bottom, top, as angles from the eye. */
  house: readonly [number, number, number, number];
  /** Its lit window: around and up. */
  lit: readonly [number, number];
};
export type Stops = { wide: Stop; tall: Stop };

/** The far house stands this far away. It only has to be far. */
const FAR = 30;
export const towards = ([x, y, z]: V3, lon: number, lat: number): V3 => [
  x + Math.sin(lon) * Math.cos(lat) * FAR, y + Math.sin(lat) * FAR, z + Math.cos(lon) * Math.cos(lat) * FAR,
];

/** The picture ends there, so the window does too. */
export const around = (f: number, vw: number, vh: number) => ({
  yaw: ROUND.yaw - 0.01 - Math.atan(vw / 2 / f),
  pitch: Math.min(0.4, Math.max(0.05, ROUND.pitch - 0.02 - Math.atan(vh / 2 / f))),
});

/** The light goes at once. For so long there is nothing, and then the field comes. */
const BLACK_S = 1;
const FIELD_S = 6;
export const eyesAt = (seconds: number) => Math.min(1, Math.max(0, (seconds - BLACK_S) / FIELD_S));

/** How much of the light is there after each starter. It never goes down again. */
export const LEVELS = [0, 0.1, 0.28, 0.58, 1];
