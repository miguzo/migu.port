import type { Blow, Drop, Layout, Move, Surface } from "./surface";
import { MAX_DROPS } from "./surface";

/** Fog, in large squares. */
const CELL = 26;
/** Where water has run and where a finger was, in small ones. */
const TRACK = 4;
/** A track stays slippery for this long. */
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
  private tcols = 1;
  private trows = 1;
  private track = new Float32Array(1);
  /** 1 where a finger took the fog away. Only that, never the strokes. */
  private gone = new Float32Array(1);
  private size = { w: 1, h: 1 };
  /** On a large window drops are larger, or they are only scratches. */
  private big = 1;
  /** On a small one runs are thinner, or they hide what is behind. */
  private slim = 1;
  private worn: Layout["worn"] = [];
  private beads: Bead[] = [];
  /** Water in front of the finger, and the way to the next bead. */
  private carried = 0;
  private next = 0;
  private down = false;
  /** How much fog there was under the finger just before. */
  private was = 0;
  private now = 0;

  constructor(private still: boolean, private onDrop: (x: number) => void) {}

  get drops(): Drop[] { return this.beads; }

  resize(w: number, h: number, move: Move, worn: Layout["worn"]) {
    this.big = clamp(Math.min(w, h) / 440, 1, 1.45);
    this.slim = 0.6 + 0.4 * clamp((this.big - 1) / 0.45, 0, 1);
    this.worn = worn;
    const carry = (from: Float32Array, cell: number, cols: number, rows: number, c1: number, r1: number, fresh = 0) =>
      Float32Array.from({ length: c1 * r1 }, (_, i) => {
        const x = Math.floor((((i % c1) + 0.5) * cell - move.x) / move.s / cell);
        const y = Math.floor(((Math.floor(i / c1) + 0.5) * cell - move.y) / move.s / cell);
        return x < 0 || y < 0 || x >= cols || y >= rows ? fresh : from[y * cols + x];
      });
    const c1 = Math.ceil(w / CELL);
    const r1 = Math.ceil(h / CELL);
    this.fog = carry(this.fog, CELL, this.cols, this.rows, c1, r1, move.fog);
    this.cols = c1;
    this.rows = r1;
    const c2 = Math.ceil(w / TRACK);
    const r2 = Math.ceil(h / TRACK);
    this.track = carry(this.track, TRACK, this.tcols, this.trows, c2, r2);
    this.gone = carry(this.gone, TRACK, this.tcols, this.trows, c2, r2);
    this.tcols = c2;
    this.trows = r2;
    this.size = { w, h };
    for (const d of this.beads) { d.x = d.x * move.s + move.x; d.y = d.y * move.s + move.y; }
  }

  private at(x: number, y: number) {
    return clamp(Math.floor(y / CELL), 0, this.rows - 1) * this.cols + clamp(Math.floor(x / CELL), 0, this.cols - 1);
  }

  private small(x: number, y: number) {
    return clamp(Math.floor(y / TRACK), 0, this.trows - 1) * this.tcols + clamp(Math.floor(x / TRACK), 0, this.tcols - 1);
  }

  /** 0 clear, 1 white. */
  fogAt(x: number, y: number) { return this.fog[this.at(x, y)] * (1 - this.gone[this.small(x, y)]); }

  /** 0 to 1: how much was wiped around here. */
  wiped(x: number, y: number, rx: number, ry = rx) {
    let sum = 0;
    let n = 0;
    for (let j = -ry; j <= ry; j += TRACK) for (let i = -rx; i <= rx; i += TRACK) {
      if (x + i < 0 || y + j < 0 || x + i >= this.size.w || y + j >= this.size.h) continue;
      sum += this.gone[this.small(x + i, y + j)];
      n++;
    }
    return n ? sum / n : 0;
  }
  get touched() { return this.gone.some((v) => v > 0); }

  /** Takes the fog off along a line. Gives back how many pixels of it there were. */
  private clear(ax: number, ay: number, bx: number, by: number, r: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const all = dx * dx + dy * dy || 1;
    const x1 = Math.min(this.tcols - 1, Math.floor((Math.max(ax, bx) + r) / TRACK));
    const y1 = Math.min(this.trows - 1, Math.floor((Math.max(ay, by) + r) / TRACK));
    let taken = 0;
    for (let j = Math.max(0, Math.floor((Math.min(ay, by) - r) / TRACK)); j <= y1; j++) {
      for (let i = Math.max(0, Math.floor((Math.min(ax, bx) - r) / TRACK)); i <= x1; i++) {
        const q = j * this.tcols + i;
        if (this.gone[q] > 0.5) continue;
        const x = (i + 0.5) * TRACK;
        const y = (j + 0.5) * TRACK;
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / all, 0, 1);
        if (Math.hypot(x - ax - dx * t, y - ay - dy * t) > r) continue;
        this.gone[q] = 1;
        taken += TRACK * TRACK * this.fog[this.at(x, y)];
      }
    }
    return taken;
  }

  /** 1 where water has just run, 0 on dry glass. */
  private trackAt(x: number, y: number) {
    const i = Math.floor(x / TRACK);
    const j = Math.floor(y / TRACK);
    if (i < 0 || j < 0 || i >= this.tcols || j >= this.trows) return 0;
    const t = this.track[j * this.tcols + i];
    return t ? clamp(1 - (this.now - t) / TRACK_S, 0, 1) : 0;
  }

  blow(b: Blow, dt: number) {
    const over = (cell: number, cols: number, rows: number, each: (i: number, d: number) => void) => {
      const x1 = Math.min(cols - 1, Math.floor((b.x + b.rx) / cell));
      const y1 = Math.min(rows - 1, Math.floor((b.y + b.ry) / cell));
      for (let y = Math.max(0, Math.floor((b.y - b.ry) / cell)); y <= y1; y++) {
        for (let x = Math.max(0, Math.floor((b.x - b.rx) / cell)); x <= x1; x++) {
          const d = Math.hypot(((x + 0.5) * cell - b.x) / b.rx, ((y + 0.5) * cell - b.y) / b.ry);
          if (d < 1) each(y * cols + x, d);
        }
      }
    };
    over(CELL, this.cols, this.rows, (i, d) => {
      const k = d < 0.6 ? 1 : (1 - d) / 0.4;
      this.fog[i] = Math.max(this.fog[i], Math.min(k, this.fog[i] + b.rate * dt * k));
    });
    if (!b.gentle) over(TRACK, this.tcols, this.trows, (i, d) => { if (d < 0.75) this.gone[i] = Math.max(0, this.gone[i] - b.rate * dt); });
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

  begin() { this.next = 14 + 30 * Math.random(); this.down = false; this.was = 0; }

  /** A finger went from a to b and pushed the fog under it together. */
  wipe(ax: number, ay: number, bx: number, by: number, r: number) {
    const taken = this.clear(ax, ay, bx, by, r);
    const d = Math.hypot(bx - ax, by - ay);
    if (!d) return;
    const tx = (bx - ax) / d;
    const ty = (by - ay) / d;
    // Only new fog gives water, and a flat hand leaves less of it than a fingertip.
    const part = Math.min(1.5, taken / (2 * r * d));
    const each = part * WATER * Math.sqrt(r / 9);
    const water = d * each;
    // Across, it stays under the line. Downwards the finger takes it along.
    const along = 0.5 * Math.max(0, ty) + 0.12;
    this.carried += water * along;
    // What already hangs there comes along with the hand.
    for (const b of this.beads) {
      const t = clamp(((b.x - ax) * tx + (b.y - ay) * ty) / d, 0, 1) * d;
      if (Math.hypot(b.x - ax - tx * t, b.y - ay - ty * t) > r * 0.8) continue;
      this.carried += (b.r ** 3 + b.feed) * 0.5;
      b.r = b.feed = 0;
    }
    // Where it comes into an open place, some of it is left at the border.
    if (this.was > 0.5 && part < 0.2 && Math.random() < 0.5) this.leave(ax, ay + r * 0.95, this.carried * 0.25);
    this.was += (part - this.was) * Math.min(1, d / r);
    // It turned at the bottom of a letter: that is where water is left.
    if (this.down && ty < -0.15) { this.put(ax, ay + r * 0.95, this.carried); this.carried = 0; }
    if (ty > 0.4) this.down = true;
    else if (ty < -0.15) this.down = false;
    this.next -= d;
    if (this.next > 0) return;
    // Nothing here is evenly spaced: often two are close, sometimes there is none for a long way.
    const gap = 32 * Math.min(4, -Math.log(1 - Math.random()));
    const share = gap * each * (1 - along);
    this.next += Math.max(2, gap);
    // The side of the line that looks down. An upright one has none.
    const nx = -ty * Math.sign(tx || 1);
    const ny = Math.abs(tx);
    if (ny < 0.4) return;
    // Most are tiny. A few get much more than their part.
    this.leave(bx + nx * r, by + ny * r, share * (0.06 + 3.4 * Math.random() ** 5) * (0.45 + 0.75 * ny));
  }

  /** Beads hang where the fog begins again, and not in a row in front of her eyes. */
  private leave(x: number, y: number, water: number) {
    if (this.fogAt(x, y + TRACK) < 0.3) return;
    if (this.worn.some((e) => Math.abs(e.y - y) < 26 && Math.abs(e.x - x) < 60) && Math.random() < 0.8) return;
    this.put(x, y, Math.max(0.5, water));
  }

  /** A fingertip, once. */
  tap(x: number, y: number, r: number) { this.clear(x, y, x, y, r); }

  lift(x: number, y: number, r: number) {
    this.put(x + (Math.random() - 0.5) * r * 0.6, y + r * 0.95, Math.min(this.carried, 260));
    this.carried = 0;
  }

  step(dt: number, surface: Surface, now: number) {
    this.now = now;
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
      want = Math.min(this.still ? 20 : 95, (5 + 40 * weight ** 0.75) * slip * (0.55 + 0.95 * hash(d.seed, 3.7)) * (1 + 0.5 * wet));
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
    // Straight down, but for small hesitations. It knows nothing of the others.
    const lean = (patch(d.seed * 70, d.y / 31) - 0.5) * 0.34 + (patch(d.seed * 30, d.y / 9) - 0.5) * 0.3;
    d.slant += (lean * (1 - 0.6 * wet) - d.slant) * (1 - Math.exp(-dy / 7));
    d.y += dy;
    d.x = clamp(d.x + dy * d.slant, d.r, this.size.w - d.r);
    d.ran += dy;

    // Where it was slow the track is wide, where it slipped it is thin. It is
    // never as wide as the drop at its foot.
    const wide = d.r * (1 - 0.3 * clamp(d.v / 80, 0, 1)) * (0.4 + 0.42 * patch(d.seed * 50, d.y / 23) + 0.14 * patch(d.seed * 20, d.y / 9))
      * (0.7 + 0.3 * smooth(0, 30, d.ran)) * this.slim * this.spread(d);
    // The top is only a film: it comes out of the fog without an end.
    surface.run(x, y, d.wide || wide, d.x, d.y, wide, Math.min(1, d.ran / ((70 + 50 * d.seed) * this.big)));
    d.wide = wide;
    const i = Math.floor(d.x / TRACK);
    const j = Math.floor(d.y / TRACK);
    if (i >= 0 && j >= 0 && i < this.tcols && j < this.trows) this.track[j * this.tcols + i] = now;

    const fog = this.fogAt(d.x, d.y) * (1 - wet);
    const water = d.r ** 3 + dy * (d.r * fog * TAKEN - d.r * d.r * LEFT * (1 - 0.6 * wet));
    d.r = Math.cbrt(Math.max(0.05, water));
    // A thread of water breaks into beads behind it.
    if (Math.random() < dy * 0.018 && d.r > 2 && this.beads.length < MAX_DROPS) {
      const r = (0.6 + 1 * Math.random() ** 2) * this.big;
      this.beads.push({
        x: x + (Math.random() - 0.5) * wide * 0.9, y: y - d.r * (0.9 + d.tail), r, tail: 0.1, seed: Math.random(),
        v: 0, slant: 0, feed: 0, slow: 1, wait: now + 1, wet: now - 3 * Math.random(), ran: 0,
      });
    }
  }

  /** Over her eyes a run is a little wider. It does not go there for that. */
  private spread(d: Bead) {
    let most = 0;
    for (const p of this.worn) {
      most = Math.max(most, (1 - smooth(10, 26, Math.abs(p.x - d.x))) * (1 - smooth(6, 90, Math.abs(p.y - d.y))));
    }
    return 1 + 0.3 * most;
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
