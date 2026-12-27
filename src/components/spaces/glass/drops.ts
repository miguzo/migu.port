import type { Blow, Drop, Layout, Move, Surface } from "./surface";
import { DRY_S, HOLD_S, MAX_DROPS, OLD_BREATH } from "./surface";

/** Fog, in large squares. */
const CELL = 26;
/** Where water has run, in small ones. */
const TRACK = 4;
/** A track pulls the next drop in for this long. */
const TRACK_S = 14;
/** Water per pixel of fog that a finger wipes, as the cube of a drop's radius. */
const WATER = 3.7;
/** Above this radius a drop is too heavy to stay, on an average piece of glass. */
const HEAVY = 3.9;
/** What a drop leaves on the way, per pixel and per square of its radius. */
const LEFT = 0.027;
/** What it takes from the fog it goes through. */
const TAKEN = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Glass is never equally clean: soft noise, 0 to 1. */
function patch(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(0, 1, x - i);
  const v = smooth(0, 1, y - j);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
}

type Bead = Drop & {
  /** Speed down the glass, and how much it goes sideways. */
  v: number; slant: number;
  /** Water still on its way into it, and how quickly that comes. */
  feed: number; slow: number;
  /** It does not move before this. */
  wait: number;
  /** When it last got water. */
  wet: number;
  ran: number;
  /** Half the width of what it leaves behind, just now. */
  wide?: number;
};

/**
 * The water on the visitor's side. A finger pushes the fog together into beads
 * under its line. They fill, join, and the heavy ones let go. Everything that
 * moves here is weight against a glass that holds: nothing is timed.
 */
export class Water {
  private cols = 1;
  private rows = 1;
  private fog = new Float32Array(1);
  private hold = new Float32Array(1);
  private tcols = 1;
  private trows = 1;
  private track = new Float32Array(1);
  private size = { w: 1, h: 1 };
  /** On a large window drops are larger, or they are only scratches. */
  private big = 1;
  private worn: Layout["worn"] = [];
  private beads: Bead[] = [];
  /** Water in front of the finger, and the way to the next bead. */
  private carried = 0;
  private next = 0;
  private down = false;
  private now = 0;

  constructor(private still: boolean, private onDrop: (x: number) => void) {}

  get drops(): Drop[] { return this.beads; }

  resize(w: number, h: number, move: Move, worn: Layout["worn"]) {
    this.big = clamp(Math.min(w, h) / 440, 1, 1.45);
    this.worn = worn;
    const carry = (from: Float32Array, cell: number, cols: number, rows: number, c1: number, r1: number) =>
      Float32Array.from({ length: c1 * r1 }, (_, i) => {
        const x = Math.floor((((i % c1) + 0.5) * cell - move.x) / move.s / cell);
        const y = Math.floor(((Math.floor(i / c1) + 0.5) * cell - move.y) / move.s / cell);
        return x < 0 || y < 0 || x >= cols || y >= rows ? 0 : from[y * cols + x];
      });
    const c1 = Math.ceil(w / CELL);
    const r1 = Math.ceil(h / CELL);
    this.fog = carry(this.fog, CELL, this.cols, this.rows, c1, r1);
    this.hold = carry(this.hold, CELL, this.cols, this.rows, c1, r1);
    this.cols = c1;
    this.rows = r1;
    const c2 = Math.ceil(w / TRACK);
    const r2 = Math.ceil(h / TRACK);
    this.track = carry(this.track, TRACK, this.tcols, this.trows, c2, r2);
    this.tcols = c2;
    this.trows = r2;
    this.size = { w, h };
    for (const d of this.beads) { d.x = d.x * move.s + move.x; d.y = d.y * move.s + move.y; }
  }

  private at(x: number, y: number) {
    return clamp(Math.floor(y / CELL), 0, this.rows - 1) * this.cols + clamp(Math.floor(x / CELL), 0, this.cols - 1);
  }

  /** 0 clear, 1 white. */
  fogAt(x: number, y: number) { return this.fog[this.at(x, y)]; }

  /** 1 where water has just run, 0 on dry glass. */
  private trackAt(x: number, y: number) {
    const i = Math.floor(x / TRACK);
    const j = Math.floor(y / TRACK);
    if (i < 0 || j < 0 || i >= this.tcols || j >= this.trows) return 0;
    const t = this.track[j * this.tcols + i];
    return t ? clamp(1 - (this.now - t) / TRACK_S, 0, 1) : 0;
  }

  blow(b: Blow, dt: number) {
    const x0 = Math.max(0, Math.floor((b.x - b.rx) / CELL));
    const x1 = Math.min(this.cols - 1, Math.floor((b.x + b.rx) / CELL));
    const y0 = Math.max(0, Math.floor((b.y - b.ry) / CELL));
    const y1 = Math.min(this.rows - 1, Math.floor((b.y + b.ry) / CELL));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(((x + 0.5) * CELL - b.x) / b.rx, ((y + 0.5) * CELL - b.y) / b.ry);
      if (d >= 1) continue;
      const k = d < 0.6 ? 1 : (1 - d) / 0.4;
      const i = y * this.cols + x;
      this.fog[i] = Math.max(this.fog[i], Math.min(k, this.fog[i] + b.rate * dt * k));
      this.hold[i] = Math.max(this.hold[i], k);
    }
  }

  keep(x: number, y: number, r: number) {
    for (let j = -r; j <= r; j += CELL) for (let i = -r; i <= r; i += CELL) {
      if (x + i < 0 || y + j < 0 || x + i > this.size.w || y + j > this.size.h) continue;
      const q = this.at(x + i, y + j);
      if (this.fog[q] > 0.1) this.hold[q] = Math.max(this.hold[q], 1 - smooth(0.5, 1, Math.hypot(i, j) / r));
    }
  }

  /** Before anybody touches it: one run in the old breath, stopped on its way. */
  old(surface: Surface) {
    const { w, h } = this.size;
    const at = w > h ? OLD_BREATH.wide : OLD_BREATH.tall;
    const k = Math.min(w, h);
    const { big } = this;
    let x = w * at.x + k * 0.07;
    let y = h * at.y - k * 0.13;
    const end = y + k * (w > h ? 0.27 : 0.42);
    let slant = 0;
    let r0 = 0.8 * big;
    const top = y;
    while (y < end) {
      slant += ((patch(3.1, y / (19 * big)) - 0.5) * 1.8 + (patch(8.7, y / 9) - 0.5) * 0.6 - slant) * 0.35;
      const gone = (y - top) / (end - top);
      const r1 = big * (0.8 + 1.3 * gone + 2.6 * patch(5.3, y / 17) ** 2);
      surface.mark("run", x, y, r0, x + slant * 3, y + 3, r1);
      x += slant * 3;
      y += 3;
      r0 = r1;
    }
    this.beads.push({
      x, y: y + big, r: 5.3 * big, tail: 0.35, seed: 0.37,
      v: 0, slant: 0, feed: 0, slow: 1, wait: 1e9, wet: 6, ran: 9,
    });
  }

  private put(x: number, y: number, water: number) {
    if (water < 0.4) return;
    if (this.beads.length >= MAX_DROPS) {
      // The glass is full of them: the water goes to the nearest one.
      let best = this.beads[0];
      for (const d of this.beads) if (Math.hypot(d.x - x, d.y - y) < Math.hypot(best.x - x, best.y - y)) best = d;
      best.feed += water;
      return;
    }
    water *= this.big ** 2.3;
    const first = Math.min(water * 0.3, 1.2 * this.big ** 3);
    this.beads.push({
      x: clamp(x, 3, this.size.w - 3), y: Math.min(y, this.size.h - 2), r: Math.cbrt(first), tail: 0, seed: Math.random(),
      v: 0, slant: 0, feed: water - first, slow: 0.8 + 4.6 * Math.random() ** 1.5,
      wait: this.now + 0.7 + 4.2 * Math.random() ** 1.6, wet: this.now, ran: 0,
    });
  }

  begin() { this.next = 4 + 10 * Math.random(); this.down = false; }

  /** A finger went from a to b and pushed the fog under it together. */
  wipe(ax: number, ay: number, bx: number, by: number, r: number) {
    const d = Math.hypot(bx - ax, by - ay);
    if (!d) return;
    const tx = (bx - ax) / d;
    const ty = (by - ay) / d;
    const water = d * this.fogAt(bx, by) * WATER * (r / 9);
    // Across, it stays under the line. Downwards the finger takes it along.
    const along = 0.5 * Math.max(0, ty) + 0.12;
    this.carried += water * along;
    // It turned at the bottom of a letter: that is where water is left.
    if (this.down && ty < -0.15) { this.put(ax, ay + r * 0.95, this.carried); this.carried = 0; }
    if (ty > 0.4) this.down = true;
    else if (ty < -0.15) this.down = false;
    this.next -= d;
    if (this.next > 0) return;
    const gap = 6 + 30 * Math.random() ** 1.7;
    const share = gap * this.fogAt(bx, by) * WATER * (r / 9) * (1 - along);
    this.next += gap;
    // The side of the line that looks down. On an upright one, either.
    let nx = -ty;
    let ny = tx;
    if (ny < 0 || (Math.abs(ny) < 0.25 && Math.random() < 0.5)) { nx = -nx; ny = -ny; }
    // An upright line hardly holds any along its sides.
    if (ny < 0.35 && Math.random() < 0.65) return;
    // Most stay small. Some get much more than their part.
    const luck = 0.25 + 2.6 * Math.random() ** 3.2;
    this.put(bx + nx * r, by + ny * r, share * luck * (0.45 + 0.75 * Math.max(0, ny)));
  }

  lift(x: number, y: number, r: number) {
    this.put(x + (Math.random() - 0.5) * r * 0.6, y + r * 0.95, this.carried);
    this.carried = 0;
  }

  /** Nothing of what was written is left anywhere in here. */
  get empty() { return !this.beads.length && !this.carried; }

  step(dt: number, surface: Surface, now: number) {
    this.now = now;
    for (let i = 0; i < this.fog.length; i++) {
      this.hold[i] = Math.max(0, this.hold[i] - dt / HOLD_S);
      this.fog[i] = Math.max(0, this.fog[i] - (dt / DRY_S) * (1 - smooth(0, 0.8, this.hold[i])));
    }
    for (const d of this.beads) this.run(d, dt, surface);
    this.join();
    this.beads = this.beads.filter((d) => d.r > 0.35 && d.y < this.size.h + d.r * 2);
  }

  private run(d: Bead, dt: number, surface: Surface) {
    const { now } = this;
    if (d.feed > 0.01) {
      const more = d.feed * (1 - Math.exp(-dt / d.slow));
      d.r = Math.cbrt(d.r ** 3 + more);
      d.feed -= more;
    }
    // Small ones go first. While the glass is damp hardly anything dries.
    const age = now - d.wet;
    const dry = 0.025 + 0.85 * smooth(9, 19, age) + 0.5 * smooth(2.2, 1.5, d.r) * smooth(2, 5, age);
    d.r = Math.sqrt(Math.max(0, d.r * d.r - dry * dt));

    const wet = Math.max(this.trackAt(d.x, d.y + d.r + 3), this.trackAt(d.x, d.y + d.r + 9));
    // Some places hold more than others. Wet ones hardly hold.
    const holds = HEAVY * this.big * (0.78 + 0.62 * patch(d.x / 23 + 7, d.y / 31)) * (1 - 0.42 * wet);
    const weight = (d.r / holds) ** 2 - 1;
    let want = 0;
    if (weight > 0 && now > d.wait) {
      const slip = 0.35 + 1.3 * patch(d.seed * 90, d.y / 17) ** 2;
      want = Math.min(this.still ? 20 : 95, (5 + 40 * weight ** 0.75) * slip * (1 + 0.5 * wet));
      if (this.still) want = Math.min(want, 20);
    }
    const before = d.v;
    d.v += (want - d.v) * (1 - Math.exp(-dt * (want > d.v ? 2.6 : 7)));
    if (want === 0 && before > 2 && d.v <= 2) {
      // It stopped. It holds on now, until there is a reason to go.
      d.v = 0;
      d.wait = now + 0.8 + 3.2 * Math.random();
    }
    const stretched = clamp(d.v / 48, 0, 1.25) + (d.ran > 6 ? 0.16 : 0);
    d.tail += (stretched - d.tail) * (1 - Math.exp(-dt * (stretched > d.tail ? 5 : 1.6)));
    if (d.v < 0.6) return;

    const x = d.x;
    const y = d.y;
    const dy = d.v * dt;
    if (!d.ran) this.onDrop(d.x);
    // It leans towards a track that is already wet, otherwise it wanders.
    const reach = d.r + 5;
    const left = this.trackAt(d.x - reach, d.y + reach);
    const right = this.trackAt(d.x + reach, d.y + reach);
    const lean = clamp((right - left) * 0.9, -0.7, 0.7) + ((patch(d.seed * 70, d.y / 26) - 0.5) * 0.9 + (patch(d.seed * 30, d.y / 8) - 0.5) * 0.7) * (1 - 0.75 * wet);
    d.slant += (lean + this.pull(d) - d.slant) * (1 - Math.exp(-dy / 7));
    d.y += dy;
    d.x = clamp(d.x + dy * d.slant, d.r, this.size.w - d.r);
    d.ran += dy;

    // Where it was slow the track is wide, where it slipped it is thin. It is
    // never as wide as the drop at its foot, and begins as a thread.
    const wide = d.r * (1 - 0.3 * clamp(d.v / 80, 0, 1)) * (0.4 + 0.42 * patch(d.seed * 50, d.y / 23) + 0.14 * patch(d.seed * 20, d.y / 9))
      * (0.4 + 0.6 * smooth(0, 16 + 30 * d.seed, d.ran)) * this.spread(d);
    surface.mark("run", x, y, d.wide || wide, d.x, d.y, wide);
    d.wide = wide;
    const i = Math.floor(d.x / TRACK);
    const j = Math.floor(d.y / TRACK);
    if (i >= 0 && j >= 0 && i < this.tcols && j < this.trows) this.track[j * this.tcols + i] = now;

    const fog = this.fogAt(d.x, d.y) * (1 - wet);
    const water = d.r ** 3 + dy * (d.r * fog * TAKEN - d.r * d.r * LEFT * (1 - 0.6 * wet));
    d.r = Math.cbrt(Math.max(0.05, water));
    // A thread of water breaks into beads behind it.
    if (Math.random() < dy * 0.045 && d.r > 2 && this.beads.length < MAX_DROPS) {
      const r = (0.6 + 1 * Math.random() ** 2) * this.big;
      this.beads.push({
        x: x + (Math.random() - 0.5) * wide * 0.9, y: y - d.r * (0.9 + d.tail), r, tail: 0.1, seed: Math.random(),
        v: 0, slant: 0, feed: 0, slow: 1, wait: now + 1, wet: now - 3 * Math.random(), ran: 0,
      });
    }
  }

  /**
   * Glass that water has run down for years is worn there, and takes the next
   * drop that comes near. It is the glass that does it, whatever was written.
   */
  private pull(d: Bead) {
    let best = 0;
    let most = 0;
    for (const p of this.worn) {
      const down = p.y - d.y;
      if (down < -12 || down > 190) continue;
      const dx = p.x - d.x;
      const near = 1 - smooth(34, 62, Math.abs(dx) / this.big);
      if (near <= most) continue;
      most = near;
      best = clamp(dx / Math.max(26, down * 0.8), -0.75, 0.75) * near;
    }
    return best;
  }

  /** And there it wets the glass more: the run is wider. */
  private spread(d: Bead) {
    let most = 0;
    for (const p of this.worn) {
      most = Math.max(most, (1 - smooth(10, 26, Math.abs(p.x - d.x))) * (1 - smooth(6, 90, Math.abs(p.y - d.y))));
    }
    return 1 + 0.6 * most;
  }

  /** Two that touch are one. The larger, or the lower, takes the other in. */
  private join() {
    const all = this.beads;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.r < 0.5) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const reach = (a.r + b.r) * 0.86;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (b.r < 0.5 || dx > reach || dx < -reach || dy > reach || dy < -reach || dx * dx + dy * dy > reach * reach) continue;
        // What a drop leaves behind stays behind.
        const above = dy > 0 ? a : b;
        const below = dy > 0 ? b : a;
        if (above.r < 1.7 && below.v > 1) continue;
        const into = Math.abs(a.r - b.r) < 0.6 ? below : a.r > b.r ? a : b;
        const gone = into === a ? b : a;
        into.feed += gone.r ** 3 + gone.feed;
        into.slow = Math.min(into.slow, 0.16);
        into.wet = Math.max(into.wet, gone.wet);
        into.ran = Math.max(into.ran, gone.ran);
        if (gone === above) into.tail = Math.min(1.3, Math.max(into.tail, Math.hypot(dx, dy) / into.r - 0.4));
        else into.y += Math.min(1.5, Math.abs(dy) * 0.3);
        into.x += dx * (into === a ? 1 : -1) * 0.12;
        if (into.v < 1) into.wait = Math.max(this.now + 0.15 + 0.6 * Math.random(), Math.min(into.wait, this.now + 0.9));
        gone.r = 0;
        gone.feed = 0;
        if (gone === a) break;
      }
    }
  }
}
