/**
 * What a sheet can lie on, seen from close: a square picture of a blank sheet,
 * and the four corners of the sheet in it, from its upper left all the way
 * round, 0 to 1. The script that makes the picture prints them.
 */
export type Corner = readonly [number, number];
export type Surface = { picture: string; corners: readonly [Corner, Corner, Corner, Corner] };

const DIR = "/next/image/spaces/pages/";
export const SURFACES = {
  aisle: { picture: `${DIR}on-aisle.webp`, corners: [[0.3085, 0.3205], [0.6384, 0.303], [0.6939, 0.7697], [0.2899, 0.7869]] },
  wall: { picture: `${DIR}on-wall.webp`, corners: [[0.3081, 0.319], [0.6382, 0.3042], [0.6939, 0.7697], [0.2901, 0.7872]] },
} satisfies Record<string, Surface>;
export const inkOf = (page: number) => `${DIR}${String(page).padStart(2, "0")}.webp`;
