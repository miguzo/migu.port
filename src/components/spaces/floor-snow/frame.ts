/**
 * Where things are in the wide picture. The numbers come with the picture, in
 * frame.json, so that another picture needs no other code.
 *
 * Units. One "hub" is the width of the hub picture, and everything is measured
 * from the centre of it, x to the right and y down. The camera is the same as
 * the hub picture's, only wider, so moving back is nothing but a change of
 * scale and there is never a seam to hide.
 */
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";

export const ART = "/next/image/spaces/floor-snow/";
export const HUB_RATIO = PICTURE_H / PICTURE_W;

/** Left, top, right, bottom. */
type Box = readonly [number, number, number, number];

export type Frame = {
  w: number;
  h: number;
  /** From the left and the top edge of the wide picture to the centre. */
  left: number;
  up: number;
  /** What the window shows at the end: a lying window, and one held upright. */
  wide: Box;
  tall: Box;
  /** The corners of the pane in front of the picture, all the way round. */
  pane: (readonly [number, number])[];
  /** There is a glass.webp: light that lies on the panes, to be added. */
  glass: boolean;
};

/**
 * The end of the television where nobody stands any more, and what the glass
 * under it gives back. Left, top, right, bottom, in pixels of the hub picture.
 */
export const EMPTY: Box = [1000, 756, 1042, 1012];

export async function loadFrame(signal: AbortSignal): Promise<Frame> {
  const res = await fetch(`${ART}frame.json`, { signal });
  if (!res.ok) throw new Error(`frame: ${res.status}`);
  const f = (await res.json()) as Frame;
  const numbers = [f.w, f.h, f.left, f.up, ...f.wide, ...f.tall, ...f.pane.flat()];
  if (numbers.length !== 20 || !numbers.every(Number.isFinite)) throw new Error("frame: numbers");
  return f;
}

/** Is this point on the pane? In hubs, from the centre of the picture. */
export function onPane({ pane }: Frame, x: number, y: number) {
  let inside = false;
  for (let a = 0, b = pane.length - 1; a < pane.length; b = a++) {
    const [ax, ay] = pane[a];
    const [bx, by] = pane[b];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Where the hub picture ends up once the visitor is outside, in CSS pixels,
 * and how far the eye may still move without passing an edge of the picture.
 */
export function seat(f: Frame, vw: number, vh: number) {
  const [l, t, r, b] = vw < vh * 0.85 ? f.tall : f.wide;
  const hub = Math.max(Math.min(vw / (r - l), vh / (b - t)), vw / f.w, vh / f.h);
  const right = vw - (f.w - f.left) * hub;
  const bottom = vh - (f.h - f.up) * hub;
  const x = clamp(vw / 2 - ((l + r) / 2) * hub, right, f.left * hub);
  const y = clamp(vh / 2 - ((t + b) / 2) * hub, bottom, f.up * hub);
  return { x, y, hub, minX: right - x, maxX: f.left * hub - x, minY: bottom - y, maxY: f.up * hub - y };
}
