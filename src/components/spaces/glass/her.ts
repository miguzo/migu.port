import type { Puff } from "./surface";

/**
 * Her breath. It is read from the clock on the wall and from nothing else: this
 * file knows no visitor, no finger, no arrival. The same second gives the same
 * breath in every window that is open on her, and while nobody looks.
 */

/** One breath belongs to each stretch of this many seconds, somewhere in it. */
const STRETCH_S = 6.7;
/** After this long nothing is left of it. */
const GONE_S = 6.5;

export type Breath = Puff & { n: number };

/** 0 to 1, always the same for the same breath. */
function chance(n: number, k: number) {
  let t = Math.imul((n ^ (k * 0x9e3779b1)) >>> 0, 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function breath(n: number, now: number): Breath {
  // Sometimes two come close together, sometimes there is a long wait.
  const begins = n * STRETCH_S + chance(n, 1) * 4.6;
  const deep = chance(n, 2);
  // Now and then she only breathes in, or not at all.
  const held = chance(n, 3) < 0.1;
  return {
    n,
    age: now - begins,
    length: 1.3 + 1.5 * deep,
    strength: held ? 0 : 0.5 + 0.5 * deep * chance(n, 4) + 0.12 * chance(n, 5),
    seed: chance(n, 6),
  };
}

/** Every breath of hers that can still be seen. `now`: seconds since 1970. */
export function breathing(now: number): Breath[] {
  const n = Math.floor(now / STRETCH_S);
  return [n - 2, n - 1, n]
    .map((i) => breath(i, now))
    .filter((b) => b.strength > 0 && b.age > 0 && b.age < GONE_S);
}
