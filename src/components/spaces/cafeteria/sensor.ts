/** The motion sensor and the four rows of tubes it switches. */

/** Without movement, the back row goes first, then the others. */
const OFF_AT = [4000, 6100, 8000, 10200];
/** Somebody who has moved for this long and stops waits less. */
const RESTLESS_MS = 12000;
const RESTLESS_GAIN_MS = 1400;
/** After this long in the dark it needs a moment to believe it. */
const ASLEEP_MS = 5000;
const HESITATE_MS = 300;

/**
 * When each row holds, in seconds after the strike. One common flash first,
 * then every row only goes up: never more than two flashes in a second.
 */
export const LATCH = [0.43, 0.55, 0.74, 0.9];
/** The last tube, on arrival: two tries, then it holds. */
const TRIES = [0.07, 0.41];
const HOLDS = 0.74;

type Row = { on: boolean; at: number; latch: number; arriving: boolean };

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

export type SensorEvent = { type: "off"; row: number; left: number } | { type: "on"; rows: number[] };

export class Sensor {
  private rows: Row[] = [0, 1, 2, 3].map(() => ({ on: true, at: -1e9, latch: 0, arriving: false }));
  private moved = Infinity;
  private restlessFrom = -1;
  private wait = 0;
  private wakeAt = 0;
  /** When the last row went off, or 0. */
  darkSince = 0;

  constructor(private reduced: boolean) {}

  /** The visitor is there. The last tube strikes in a moment. */
  arrive(now: number, strikeIn: number) {
    this.moved = now;
    if (!this.reduced) Object.assign(this.rows[3], { at: now + strikeIn, latch: HOLDS, arriving: true });
  }

  move(now: number) {
    if (this.moved === Infinity) return;
    if (this.restlessFrom < 0 || now - this.moved > 1500) this.restlessFrom = now;
    this.wait = now - this.restlessFrom > RESTLESS_MS ? RESTLESS_GAIN_MS : 0;
    this.moved = now;
    if (!this.wakeAt && this.rows.some((r) => !r.on)) {
      const asleep = this.darkSince > 0 && now - this.darkSince > ASLEEP_MS;
      this.wakeAt = now + (asleep ? HESITATE_MS : 0);
    }
  }

  update(now: number): SensorEvent | null {
    if (this.wakeAt) {
      if (now < this.wakeAt) return null;
      this.wakeAt = 0;
      this.darkSince = 0;
      const rows = [0, 1, 2, 3].filter((i) => !this.rows[i].on);
      rows.forEach((i, n) => { this.rows[i] = { on: true, at: now, latch: LATCH[n], arriving: false }; });
      return { type: "on", rows };
    }
    const off = this.off;
    if (off < 4 && now - this.moved >= OFF_AT[off] - this.wait) {
      const row = 3 - off;
      this.rows[row] = { on: false, at: now, latch: 0, arriving: false };
      if (row === 0) this.darkSince = now;
      return { type: "off", row, left: row };
    }
    return null;
  }

  /** How many rows are off. */
  get off() {
    return this.rows.filter((r) => !r.on).length;
  }

  /** Light of a row, 0 to 1. */
  level(i: number, now: number) {
    const { on, at, latch, arriving } = this.rows[i];
    const t = (now - at) / 1000;
    if (this.reduced) return on ? smooth(t / 0.8) : 1 - smooth(t / 1.1);
    // The afterglow: the powder in the tube gives back a little of its light.
    if (!on) return Math.max(1 - t / 0.05, 0.1 * Math.exp(-t / 0.5) + 0.025 * Math.exp(-t / 1.8));
    const hold = smooth((t - latch) / 0.05);
    if (arriving) {
      let v = 0.03;
      for (const a of TRIES) if (t > a) v = Math.max(v, 0.5 * Math.exp(-(t - a) / 0.07));
      return Math.max(v, hold);
    }
    const strike = t > 0.05 ? 0.42 * Math.exp(-(t - 0.05) / 0.08) + 0.04 : 0;
    // The back row has never been quite right.
    const dip = i === 3 && t > 1.6 && t < 1.68 ? 0.45 : 1;
    return Math.max(strike, hold) * dip;
  }
}

/** Less than this is a hand that trembles, not a hand that moves. */
const SLOP = { mouse: 3, touch: 6 };
const FORGET_MS = 700;

/**
 * Tells a movement from a tremor, and from the pointer events a browser sends
 * by itself when the page changes under a pointer that has not moved.
 */
export class Stillness {
  private x = NaN;
  private y = NaN;
  private at = 0;

  /** A finger has just landed, or the pointer is somewhere new. */
  rest(x: number, y: number, now: number) {
    this.x = x;
    this.y = y;
    this.at = now;
  }

  moved(x: number, y: number, now: number, touch: boolean) {
    if (Number.isNaN(this.x)) {
      this.rest(x, y, now);
      return false;
    }
    const far = Math.hypot(x - this.x, y - this.y) > (touch ? SLOP.touch : SLOP.mouse);
    if (far || now - this.at > FORGET_MS) this.rest(x, y, now);
    return far;
  }
}
