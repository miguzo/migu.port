/**
 * One rule in every place: the hand looks, a click walks. The middle goes on,
 * the bottom goes one place back, and the cursor says which. Nothing is drawn
 * on the picture. A finger has no cursor: it drags to look, and the same rule.
 */
export type Way = "on" | "back";
/** A thing to take in the hand has the hand. */
export type Sign = Way | "thing";

const TURN: Record<Way, number> = { on: 0, back: 180 };
const CHEVRON = "M6 21 L16 11 L26 21";
/** 32 pixels: a larger one is not shown by Chrome near the edge of the window. */
const arrow = (way: Way) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<g transform="rotate(${TURN[way]} 16 16)"><path d="${CHEVRON}" stroke="#0b0c0e" stroke-opacity=".75" stroke-width="6.5"/>` +
    `<path d="${CHEVRON}" stroke="#f4f1ea" stroke-width="2.8"/></g></svg>`,
  )}") 16 16, pointer`;
/** The same ink as the arrows, so that it is one language, and as large. */
const HAND = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M11.6 18.4V5.4a2.2 2.2 0 0 1 4.4 0v7.2a2.1 2.1 0 0 1 4.1.5v.8a2.1 2.1 0 0 1 4 .7v.9a2 2 0 0 1 3.6 1.2V21c0 5.4-3.1 8.6-7.9 8.6h-1.6c-3.2 0-5.2-1.2-7-3.9L6.7 19.6c-1.5-2.2 1.3-4.5 3.2-2.7z" fill="#f4f1ea" stroke="#0b0c0e" stroke-width="2"/>` +
  `<path d="M16 12.6v5M20.1 13.9v4M24.1 15.5v3" fill="none" stroke="#0b0c0e" stroke-width="1.3" stroke-opacity=".7"/></svg>`,
)}") 14 4, pointer`;
const CURSOR: Record<Sign, string> = { on: arrow("on"), back: arrow("back"), thing: HAND };
/** A thing answers a little before the hand is on it, in pixels. */
const REACH = 22;
const AROUND = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * REACH, Math.sin((i * Math.PI) / 4) * REACH]);
/** What is under the hand, or else a thing right beside it. Not for the bottom, which is the way back. */
export function reach<T>(x: number, y: number, under: (x: number, y: number) => T | null, isThing: (it: T) => boolean): T | null {
  const here = under(x, y);
  if (here && isThing(here)) return here;
  for (const [dx, dy] of AROUND) {
    const beside = under(x + dx, y + dy);
    if (beside && isThing(beside)) return beside;
  }
  return here;
}
/** How much of the window is the bottom. */
const BOTTOM = 0.24;
export const atBottom = (y: number, vh: number) => y > vh * (1 - BOTTOM);
/** Where the hand is, -1 to 1 from one side to the other. Calm in the middle. */
export const looking = (x: number, vw: number) => {
  const at = Math.min(1, Math.max(-1, (x / vw) * 2 - 1));
  return Math.sign(at) * Math.abs(at) ** 1.4;
};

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
