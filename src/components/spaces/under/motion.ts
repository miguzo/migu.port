/**
 * How a body goes down and comes back. One number, `d`, from 0 (the hub
 * picture) to 1 (the bottom). Nothing in here knows about pixels.
 */

/** Down to here the visitor is going through the surface. */
export const CROSS = 0.08;
/** Where a single tap takes you: the first letter. */
export const TAP_DEPTH = 0.2;
const TAP_HANG_S = 2.6;
/** A press shorter than this was a tap. */
export const TAP_MS = 350;
/** How long somebody can stay at the bottom. */
const AIR_S = 11;
const BREATH_S = 4.6;

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class Body {
  d = 0;
  v = 0;
  /** 0 to 1: the longer you hold, the heavier you are. */
  weight = 0;
  /** 1 to 0, spent only at the bottom. */
  air = 1;
  /** -1 breathing in, 1 letting it out. */
  breath = 0;
  /** True for one step at the start of each breath out. */
  exhaled = false;
  held = false;
  private spent = false;
  private auto = 0;
  private lungs = 0.35;

  press() {
    this.held = true;
    this.spent = false;
    this.auto = 0;
  }

  release() {
    this.held = false;
  }

  /** A tap: down to the first letter, a moment there, and up. */
  dip() {
    this.held = false;
    this.auto = TAP_HANG_S;
  }

  get sinking() {
    return (this.held && !this.spent) || this.auto > 0;
  }

  /** `slow` from 0 to 1: a letter is being read. */
  step(dt: number, slow = 0) {
    const down = this.held && !this.spent;
    this.weight += ((down ? 1 : 0) - this.weight) * (1 - Math.exp(-dt / (down ? 5.5 : 0.8)));

    // Breathing out sinks a body, breathing in holds it for a moment.
    const before = this.lungs;
    this.lungs = (this.lungs + dt / BREATH_S) % 1;
    this.exhaled = down && this.lungs < before;
    this.breath = this.lungs < 0.45 ? Math.sin((this.lungs / 0.45) * Math.PI) : -0.7 * Math.sin(((this.lungs - 0.45) / 0.55) * Math.PI);

    let want: number;
    if (down) {
      const free = (0.05 + 0.046 * this.weight) * (1 + 0.42 * this.breath * smooth(CROSS, 0.2, this.d)) * (1 - 0.4 * slow);
      want = mix(CROSS / 1.45, free, smooth(CROSS * 0.7, CROSS * 1.5, this.d)) * smooth(1.005, 0.93, this.d);
    } else if (this.auto > 0) {
      const left = TAP_DEPTH - this.d;
      want = Math.min(clamp(left * 1.7, -0.05, 0.085), CROSS / 1.2);
      if (left < 0.012) this.auto -= dt;
    } else {
      want = -this.rise();
    }
    // Water is heavy, and heavier further down.
    this.v += (want - this.v) * (1 - Math.exp(-dt / (0.22 + 0.55 * this.d)));
    if (this.v < 0) this.v = Math.max(this.v, -this.rise());
    this.d = clamp(this.d + this.v * dt);
    if (this.d === 1 || this.d === 0) this.v = 0;

    if (down && this.d > 0.93) this.air = Math.max(0, this.air - dt / AIR_S);
    else this.air = Math.min(1, this.air + dt / 2.2);
    // Nobody can stay, not even by holding on.
    if (this.air === 0) this.spent = true;
  }

  /** Faster near the top, then time to see the surface go by. */
  private rise() {
    return mix(CROSS / 0.85, 0.1 + 0.27 * (1 - this.d) ** 1.6, smooth(CROSS, CROSS + 0.12, this.d));
  }
}
