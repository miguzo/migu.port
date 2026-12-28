/**
 * One rule in every place: the middle goes on, the sides turn the head, the
 * bottom goes one place back. The cursor says which. Nothing is drawn on the
 * picture. A finger has no cursor, and the same rule.
 */
export type Way = "left" | "right" | "on" | "back";
/** A thing to take in the hand has the hand. */
export type Sign = Way | "thing";

const TURN: Record<Way, number> = { left: -90, right: 90, on: 0, back: 180 };
const CHEVRON = "M6 21 L16 11 L26 21";
/** 32 pixels: a larger one is not shown by Chrome near the edge of the window. */
const arrow = (way: Way) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<g transform="rotate(${TURN[way]} 16 16)"><path d="${CHEVRON}" stroke="#0b0c0e" stroke-opacity=".75" stroke-width="6.5"/>` +
    `<path d="${CHEVRON}" stroke="#f4f1ea" stroke-width="2.8"/></g></svg>`,
  )}") 16 16, pointer`;
const CURSOR: Record<Sign, string> = {
  left: arrow("left"), right: arrow("right"), on: arrow("on"), back: arrow("back"), thing: "pointer",
};
/** How much of the window is a side, and how much the bottom. */
const SIDE = 0.16;
const BOTTOM = 0.24;

/** On which side of the window is this, if it is on one? */
export const sideOf = (x: number, vw: number): "left" | "right" | null =>
  x < vw * SIDE ? "left" : x > vw * (1 - SIDE) ? "right" : null;
export const atBottom = (y: number, vh: number) => y > vh * (1 - BOTTOM);

export class Guide {
  private was: Sign | null = null;

  constructor(private host: HTMLElement) {}

  /** Null: the cursor of the place itself. */
  show(sign: Sign | null) {
    if (sign === this.was) return;
    this.was = sign;
    this.host.dataset.sign = sign ?? "";
    this.host.style.cursor = sign ? CURSOR[sign] : "";
  }

  dispose() { this.show(null); }
}
