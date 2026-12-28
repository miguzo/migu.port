/**
 * The cafeteria on foot: four places, and a cut from one to the next. Metres,
 * x to the right, y up, z away. The same as in the script that makes the
 * pictures, except the last window, which comes with room.json.
 */
import { DOORWAY, type V3 } from "./plan";

export type Place = "hall" | "painting" | "note" | "window";
export const PLACES: Place[] = ["hall", "painting", "note", "window"];

export const EYES: Record<"hall" | "painting", V3> = { hall: [0.3, 1.55, 2.55], painting: [0.5, 1.55, 11.55] };
/** Where one looks on arriving: around and up, in radians. A narrow window turns to the table. */
export const REST = {
  hall: { wide: [0.03, -0.1], tall: [-0.17, -0.12] },
  painting: { wide: [-0.2, 0.05], tall: [-0.225, 0.05] },
} as const;

/** Sheets that were lost here. Any page of the deck can lie there. */
export type Spot = "aisle" | "wall";
export type Goal = Place | Spot | "carnet" | "out" | "house" | "light" | "back";
/** What can be touched: two corners of it in the room, the nearest first. */
type Thing = { to: Goal; a: V3; b: V3 };
const PAINTING: Thing = { to: "painting", a: [-1.72, 2.83, 15], b: [1.13, 0.83, 15] };
const WINDOWS: Thing = { to: "window", a: [-8.75, 2.4, 15], b: [-2.0, 1.04, 15] };
const DOOR: Thing = { to: "out", a: DOORWAY[0], b: DOORWAY[1] };
export const THINGS: Record<"hall" | "painting", Thing[]> = {
  hall: [{ to: "note", a: [-0.6, 0.74, 4.95], b: [-0.34, 0.74, 4.66] }, { to: "carnet", a: [1.77, 0.75, 5.13], b: [2.13, 0.75, 4.91] }, { to: "aisle", a: [0.62, 0, 5.72], b: [0.94, 0, 5.38] }, PAINTING, WINDOWS, DOOR],
  painting: [{ to: "wall", a: [-0.78, 0, 14.62], b: [-0.46, 0, 14.38] }, WINDOWS, DOOR],
};
/** A touch on nothing goes on: there is always a next place. */
export const ONWARDS: Record<Place, Goal | null> = { hall: "painting", painting: "window", note: "back", window: null };
