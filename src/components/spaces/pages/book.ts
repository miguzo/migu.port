/**
 * What visitors leave in the book. For now it stays with the one who wrote it,
 * on this device. `Shelf` is all the book needs: to share the pages, another
 * one that talks to a server takes its place, and nothing else changes. Only
 * lines of the pen go in: no text, no files.
 */
import { PAGE, type Stroke } from "./pen";

export type Leaf = Stroke[];
export type Shelf = { read: () => Leaf[]; write: (leaves: Leaf[]) => void };

const KEY = "carnet";
const LEAVES = 60;
const STROKES = 1200;
const POINTS = 3 * 4000;

/** Whatever comes from outside is made into lines, or is dropped. */
function clean(it: unknown): Leaf[] {
  if (!Array.isArray(it)) return [];
  return it.slice(0, LEAVES).map((leaf) => (Array.isArray(leaf) ? leaf : []).slice(0, STROKES).filter(
    (s): s is Stroke => Array.isArray(s) && s.length >= 3 && s.length % 3 === 0 && s.length <= POINTS
      && s.every((v) => Number.isInteger(v) && v >= 0 && v <= PAGE.h),
  ));
}

export const here: Shelf = {
  read() {
    try { return clean(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return []; }
  },
  write(leaves) {
    try { localStorage.setItem(KEY, JSON.stringify(leaves)); } catch { /* full, or not allowed to remember */ }
  },
};
export const FULL = { leaves: LEAVES, strokes: STROKES, points: POINTS };
