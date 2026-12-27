import type { Blow, Drop, Move, Surface } from "./surface";
import { FOG_S, MAX_DROPS } from "./surface";

const CELL = 26;
/** Water in one place before it lets go, in pixels of wiped fog. */
const ENOUGH = 58;
/** From the glass touched by a drop to the glass touched by the next one. */
const REST_S = 2.2;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Running = Drop & {
  /** Speed now, speed wanted, and how long it goes on wanting that. */
  v: number; want: number; until: number;
  side: number; full: number; heard: boolean;
};

/**
 * The visitor's side of the glass in large squares: how much fog there is, and
 * how much water a finger has pushed together. The graphics card knows this
 * exactly, but asking it would stop the picture.
 */
export class Water {
  private cols = 1;
  private rows = 1;
  private fog = new Float32Array(1);
  private wet = new Float32Array(1);
  private size = { w: 1, h: 1 };
  private running: Running[] = [];
  private rest = 0;
  /** Water in front of the finger. It is left where the finger leaves. */
  private carried = 0;

  constructor(private still: boolean, private onDrop: (x: number) => void) {}

  get drops(): Drop[] { return this.running; }

  resize(w: number, h: number, move: Move) {
    const { cols, rows, fog, wet } = this;
    this.cols = Math.ceil(w / CELL);
    this.rows = Math.ceil(h / CELL);
    this.size = { w, h };
    const carry = (from: Float32Array) => Float32Array.from({ length: this.cols * this.rows }, (_, i) => {
      const x = Math.floor((((i % this.cols) + 0.5) * CELL - move.x) / move.s / CELL);
      const y = Math.floor(((Math.floor(i / this.cols) + 0.5) * CELL - move.y) / move.s / CELL);
      return x < 0 || y < 0 || x >= cols || y >= rows ? 0 : from[y * cols + x];
    });
    this.fog = carry(fog);
    this.wet = carry(wet);
    for (const d of this.running) { d.x = d.x * move.s + move.x; d.y = d.y * move.s + move.y; }
  }

  private at(x: number, y: number) {
    return clamp(Math.floor(y / CELL), 0, this.rows - 1) * this.cols + clamp(Math.floor(x / CELL), 0, this.cols - 1);
  }

  /** 0 clear, 1 white. */
  fogAt(x: number, y: number) { return this.fog[this.at(x, y)]; }

  private inside(b: Omit<Blow, "side">, each: (i: number, k: number) => void) {
    const x0 = Math.max(0, Math.floor((b.x - b.rx) / CELL));
    const x1 = Math.min(this.cols - 1, Math.floor((b.x + b.rx) / CELL));
    const y0 = Math.max(0, Math.floor((b.y - b.ry) / CELL));
    const y1 = Math.min(this.rows - 1, Math.floor((b.y + b.ry) / CELL));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(((x + 0.5) * CELL - b.x) / b.rx, ((y + 0.5) * CELL - b.y) / b.ry);
      if (d < 1) each(y * this.cols + x, d < 0.6 ? 1 : (1 - d) / 0.4);
    }
  }

  blow(b: Omit<Blow, "side">, dt: number) {
    this.inside(b, (i, k) => { this.fog[i] = Math.max(this.fog[i], Math.min(k, this.fog[i] + b.rate * dt * k)); });
  }

  dry(b: Omit<Blow, "side">, dt: number) {
    this.inside(b, (i, k) => {
      this.fog[i] = Math.max(0, this.fog[i] - b.rate * dt * k);
      this.wet[i] = Math.max(0, this.wet[i] - 40 * b.rate * dt * k);
    });
  }

  /** A finger went from a to b and pushed the water under it. */
  wipe(ax: number, ay: number, bx: number, by: number, r: number) {
    const d = Math.hypot(bx - ax, by - ay);
    this.carried += d * this.fogAt(bx, by) * (by > ay ? 0.62 : 0.4);
    // It holds only so much. The rest stays along the way.
    const over = Math.max(0, this.carried - 88);
    this.carried -= over;
    this.wet[this.at(bx, by + r)] += over;
  }

  lift(x: number, y: number, r: number) {
    this.wet[this.at(x, y + r)] += this.carried;
    this.carried = 0;
  }

  step(dt: number, surface: Surface, now: number) {
    this.rest -= dt;
    const gone = (dt * 1.1) / FOG_S;
    for (let i = 0; i < this.fog.length; i++) {
      this.fog[i] = Math.max(0, this.fog[i] - gone);
      this.wet[i] = Math.max(0, this.wet[i] - dt * 2.2);
    }
    if (this.rest <= 0 && this.running.length < MAX_DROPS) this.release(surface, now);
    for (const d of this.running) this.run(d, dt, surface, now);
    this.running = this.running.filter((d) => d.r > 1.7 && d.y < this.size.h + d.r * 3);
  }

  private release(surface: Surface, now: number) {
    let best = -1;
    for (let i = 0; i < this.wet.length; i++) if (this.wet[i] > ENOUGH && (best < 0 || this.wet[i] > this.wet[best])) best = i;
    if (best < 0) return;
    this.wet[best] *= 0.2;
    this.rest = REST_S * (0.7 + Math.random());
    const x = ((best % this.cols) + 0.25 + 0.5 * Math.random()) * CELL;
    const y = (Math.floor(best / this.cols) + 0.5) * CELL;
    const r = 3.4 + 1.8 * Math.random();
    // Without movement the water stays where it was pushed.
    if (this.still) { surface.bead(x, y, r); return; }
    this.running.push({ x, y, r, tail: 0, v: 0, want: 0, until: now + 0.5 + Math.random() * 0.8, side: 0, full: r, heard: false });
  }

  private run(d: Running, dt: number, surface: Surface, now: number) {
    if (now > d.until) {
      // It holds on, lets go, holds on again.
      const stuck = d.want === 0;
      d.want = stuck ? 26 + 92 * Math.random() ** 1.6 : 0;
      d.until = now + (stuck ? 0.5 + 1.3 * Math.random() : 0.25 + 1.1 * Math.random());
      d.side = (Math.random() - 0.5) * 0.34;
      if (stuck && !d.heard) { d.heard = true; if (Math.random() < 0.45) this.onDrop(d.x); }
    }
    d.v += (d.want - d.v) * (1 - Math.exp(-dt * (d.want ? 2.4 : 6)));
    d.tail += (clamp(d.v / 70, 0, 1.3) - d.tail) * (1 - Math.exp(-dt * 5));
    if (d.v < 1) return;
    const x = d.x;
    const y = d.y;
    d.y += d.v * dt;
    d.x = clamp(d.x + d.v * dt * d.side, d.r, this.size.w - d.r);
    surface.mark("mine", x, y, d.r * 0.74, d.x, d.y, d.r * 0.74);
    // It drinks the fog it meets and leaves itself behind on clear glass.
    const fog = this.fogAt(d.x, d.y);
    d.r = Math.min(d.full * 1.25, d.r + d.v * dt * (fog * 0.012 - 0.0075));
    const i = this.at(d.x, d.y);
    d.r = Math.min(d.full * 1.3, d.r + this.wet[i] * 0.004);
    this.wet[i] = 0;
    if (Math.random() < d.v * dt * 0.02) surface.bead(d.x + (Math.random() - 0.5) * 2, y - d.r, 1 + Math.random() * 1.2);
  }
}
