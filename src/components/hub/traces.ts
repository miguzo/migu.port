/**
 * What a visit leaves in the room. In memory only: closing or reloading the
 * page forgets it, going to another page of the site does not.
 */

/** Her window in the hub picture: left, top, right, bottom, in its pixels. */
export const GLASS_BOX = [1170, 390, 1494, 862] as const;

let onGlass: HTMLCanvasElement | null = null;
let onWall = { torn: false, dark: false };

/**
 * The fog that is left on her window. The canvas covers GLASS_BOX, red is how
 * much of it: 255 fogged, 0 wiped clear. Null: nothing is left.
 */
export function leaveOnGlass(canvas: HTMLCanvasElement | null) {
  onGlass = canvas;
}
export const leftOnGlass = () => onGlass;

/** The strip has been open, and whether the light was put out behind it. */
export function leaveOnWall(now: Partial<typeof onWall>) {
  onWall = { ...onWall, ...now };
}
export const leftOnWall = (): Readonly<typeof onWall> => onWall;
