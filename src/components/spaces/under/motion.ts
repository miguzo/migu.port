/**
 * How a body goes down and comes back. One number, `d`, from 0 (the hub
 * picture) to 1 (the bottom). Nothing in here knows about pixels.
 */

/** Down to here the visitor is going through the surface. */
export const CROSS = 0.08;
/** Where a single tap takes you: under, just long enough to want more. */
export const DIP = 0.2;
const DIP_HANG_S = 0.45;
/** Opened by its address, one floats here until somebody presses. */
export const FLOAT = 0.15;
/** Let go below this and the water does the rest: it is black already. */
export const DEEP = 0.945;
const BREATH_S = 4.4;

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * sink: held. dip: one tap, down a little and back. rise: on the way up.
 * rest: at the bottom, nothing is held. float: under the surface, waiting.
 */
export type Mode = "sink" | "dip" | "rise" | "rest" | "float";

export class Body {
  d = 0;
  v = 0;
  mode: Mode = "dip";
  /** 0 to 1: the longer you hold, the heavier you are. */
  weight = 0;
  /** -1 with full lungs, which pull upwards, to 1 with empty ones. */
  breath = 0;
  private hang = 0;
  private lungs = 0.5;
  private time = 0;

  press() {
    this.mode = "sink";
  }

  release() {
    if (this.mode !== "sink") return;
    if (this.d >= DEEP) this.mode = "rest";
    else if (this.d < DIP) this.dip();
    else this.mode = "rise";
  }

  dip() {
    this.mode = "dip";
    this.hang = DIP_HANG_S;
  }

  up() {
    this.mode = "rise";
  }

  float() {
    this.d = FLOAT;
    this.mode = "float";
  }

  get down() {
    return this.mode === "sink" || this.mode === "rest";
  }

  step(dt: number) {
    const { down, d } = this;
    this.time += dt;
    this.weight += ((down ? 1 : 0) - this.weight) * (1 - Math.exp(-dt / (down ? 4.5 : 0.7)));
    this.lungs = (this.lungs + dt / BREATH_S) % 1;
    this.breath = Math.sin(this.lungs * 2 * Math.PI);

    let want: number;
    if (down) {
      // Full lungs nearly stop you near the top. Further down they hardly count.
      const pull = mix(0.8, 0.22, smooth(CROSS, 0.75, d));
      const free = (0.044 + 0.068 * this.weight) * (1 + pull * this.breath);
      want = mix(CROSS / 1.25, free, smooth(CROSS * 0.7, CROSS * 1.6, d)) * mix(0.1, 1, smooth(1, 0.9, d));
    } else if (this.mode === "dip") {
      const left = DIP - d;
      want = Math.min(clamp(left * 2, -0.05, 0.11), CROSS / 1.05);
      if (left < 0.03) this.hang -= dt;
      if (this.hang <= 0) this.mode = "rise";
    } else if (this.mode === "float") {
      want = (FLOAT + 0.012 * Math.sin(this.time * 1.1) - d) * 1.2;
    } else {
      want = -this.rise();
    }
    // Water is heavy, and heavier further down. Going up it lets go sooner.
    const drag = this.mode === "rise" ? 0.2 + 0.2 * d : 0.22 + 0.5 * d;
    this.v += (want - this.v) * (1 - Math.exp(-dt / drag));
    this.d = clamp(d + this.v * dt);
    if (this.d === 1 || this.d === 0) this.v = 0;
  }

  /** Slow to leave the bottom, faster near the top, then the surface goes by. */
  private rise() {
    return mix(CROSS / 0.75, 0.13 + 0.25 * (1 - this.d) ** 1.2, smooth(CROSS, CROSS + 0.12, this.d));
  }
}
