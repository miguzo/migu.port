import { dice } from "./standins";
import type { Move } from "./surface";

/** How much of a word she still has, each time she writes. */
const KEPT = [0.85, 0.6, 0.35, 0.12];
/** She breaks a line into pieces this long, in heights of the word. */
const PIECE = 0.27;
/** Slower than the visitor, and a little larger. */
const SLOWER = 1.7;
const LARGER = 1.12;
/** Points along a line, in pixels. */
const EVERY = 3;
/** Nobody watches somebody else write for longer than this. */
const LONGEST_S = 24;
const MAX_POINTS = 6000;

type Point = { x: number; y: number; t: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Place = { w: number; h: number; finger: number };

/** One moment of her finger. `on`: it touches the glass. */
export type Moment = { t: number; x: number; y: number; r: number; on: boolean };
export type Answer = {
  kind: "write" | "touch" | "breath";
  /** Where her breath has to be, before the finger comes. */
  fog: { x: number; y: number; rx: number; ry: number };
  /** Where the visitor's side has to be dry, or nobody would see it. */
  clear: { x: number; y: number; rx: number; ry: number };
  path: Moment[];
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A line with a point every few pixels, without the shake of a mouse. */
function even(line: Point[]): Point[] {
  const out: Point[] = [line[0]];
  let left = EVERY;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    let at = left;
    for (; at <= d; at += EVERY) {
      const k = at / d;
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, t: a.t + (b.t - a.t) * k });
    }
    left = at - d;
  }
  out.push(line[line.length - 1]);
  return out.map((p, i) => {
    const n = Math.min(3, i, out.length - 1 - i);
    let x = 0;
    let y = 0;
    for (let k = -n; k <= n; k++) { x += out[i + k].x; y += out[i + k].y; }
    return { x: x / (2 * n + 1), y: y / (2 * n + 1), t: p.t };
  });
}

/**
 * What she remembers of what the visitor wrote.
 *
 * The rule of her forgetting: every answer in which her finger reaches the glass
 * costs one step (85, 60, 35, 12 percent, one fingertip, only fog), whatever the
 * word. A new word is a new memory but does not give a step back. To breathe
 * again without writing asks for the same word, and what was missing from it
 * stays missing. Leaving the glass is the only way to begin again.
 */
export class Memory {
  private lines: Point[][] = [];
  private points = 0;
  private open: Point[] | null = null;
  /** Each piece of the word and its place in the queue of things to lose. */
  private rank: number[][] | null = null;
  /** She has begun to answer: the next line is another word. */
  private answered = false;
  private words = 0;
  private steps = 0;
  private last: { x: number; y: number } | null = null;

  get empty() { return !this.lines.length; }

  begin(x: number, y: number, t: number) {
    if (this.answered) {
      this.lines = [];
      this.points = 0;
      this.answered = false;
      this.words++;
    }
    this.rank = null;
    this.open = [{ x, y, t }];
    this.lines.push(this.open);
    this.last = { x, y };
  }

  move(x: number, y: number, t: number) {
    if (!this.open || this.points > MAX_POINTS) return;
    const p = this.open[this.open.length - 1];
    if (Math.hypot(x - p.x, y - p.y) < 1) return;
    this.open.push({ x, y, t });
    this.points++;
    this.last = { x, y };
  }

  end() { this.open = null; }

  /** The dot of an i belongs to the word. After her answer it is only a touch. */
  dot(x: number, y: number, t: number) {
    this.last = { x, y };
    if (this.answered) return;
    this.begin(x, y, t);
    this.end();
  }

  /** Her finger is on the glass: from here on it counts. */
  spend() {
    this.steps++;
    this.answered = true;
  }

  /**
   * The window changed, or the phone was turned. The word keeps its size and its
   * place around the middle, as long as it still fits. It is never stretched.
   */
  carry(from: { w: number; h: number }, to: { w: number; h: number }): Move {
    const b = this.empty ? { x0: from.w / 2, y0: from.h / 2, x1: from.w / 2, y1: from.h / 2 } : this.box(this.lines);
    const pad = 24;
    const s = Math.min(1, (to.w - 2 * pad) / Math.max(1, b.x1 - b.x0), (to.h - 2 * pad) / Math.max(1, b.y1 - b.y0));
    const x = clamp((to.w - from.w * s) / 2, pad - b.x0 * s, to.w - pad - b.x1 * s);
    const y = clamp((to.h - from.h * s) / 2, pad - b.y0 * s, to.h - pad - b.y1 * s);
    const go = (p: { x: number; y: number }) => { p.x = p.x * s + x; p.y = p.y * s + y; };
    for (const line of this.lines) line.forEach(go);
    if (this.last) go(this.last);
    return { x, y, s };
  }

  private box(lines: Point[][]): Box {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const line of lines) for (const p of line) {
      b.x0 = Math.min(b.x0, p.x);
      b.y0 = Math.min(b.y0, p.y);
      b.x1 = Math.max(b.x1, p.x);
      b.y1 = Math.max(b.y1, p.y);
    }
    return b;
  }

  answer(place: Place): Answer {
    const at = this.last ?? { x: place.w / 2, y: place.h * 0.6 };
    const small = Math.min(place.w, place.h) * 0.34;
    const around = {
      x: clamp(at.x, small * 0.7, place.w - small * 0.7),
      y: clamp(at.y, small * 0.6, place.h - small * 0.6),
      rx: small, ry: small * 0.86,
    };
    const clear = { ...around, rx: around.rx * 1.1, ry: around.ry * 1.1 };
    if (this.empty || this.steps > KEPT.length) return { kind: "breath", fog: around, clear, path: [] };
    // Where the visitor's finger was last. Only the glass is between them.
    if (this.steps === KEPT.length) return { kind: "touch", fog: around, clear, path: this.touch(at, place) };
    return this.write(place);
  }

  private touch(at: { x: number; y: number }, place: Place): Moment[] {
    const r = place.finger * 1.1;
    const path: Moment[] = [{ t: 0, x: at.x + 10, y: at.y + 22, r, on: false }];
    for (let i = 0; i <= 26; i++) path.push({ t: 0.7 + i * 0.1, x: at.x, y: at.y + i * 0.05, r, on: true });
    path.push({ t: 4, x: at.x + 4, y: at.y + 16, r, on: false });
    return path;
  }

  private write(place: Place): Answer {
    const lines = this.lines.map(even);
    const box = this.box(lines);
    const wide = box.x1 - box.x0;
    const tall = Math.max(box.y1 - box.y0, wide * 0.22, place.finger * 3);
    const roll = dice(1009 * (this.words + 1) + lines.length);

    const count = this.rank?.map((r) => r.length) ?? lines.map((line) => Math.max(1, Math.round(((line.length - 1) * EVERY) / (PIECE * tall))));
    if (!this.rank) {
      // One queue for the whole word, drawn once. The front of it goes last.
      const total = count.reduce((a, b) => a + b, 0);
      const queue = Array.from({ length: total }, (_, i) => i);
      for (let i = total - 1; i > 0; i--) {
        const j = Math.floor(roll() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
      }
      let n = 0;
      this.rank = count.map((c) => Array.from({ length: c }, () => queue[n++] / total));
    }
    const kept = KEPT[Math.min(this.steps, KEPT.length - 1)];
    const has = (line: number, piece: number) => {
      const r = this.rank![line][piece];
      return r < kept || r === 0;
    };

    // ---------- WHERE ----------
    const pad = place.finger * 2.4;
    const size = Math.min(LARGER, (place.w - 2 * pad) / Math.max(wide, 1), (place.h - 2 * pad) / Math.max(box.y1 - box.y0, 1));
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    const hw = (wide * size) / 2;
    const hh = ((box.y1 - box.y0) * size) / 2;
    const x0 = clamp(cx, pad + hw, Math.max(pad + hw, place.w - pad - hw));
    const under = box.y1 + place.finger * 4.4 + hh;
    const below = under + hh + pad <= place.h;
    const y0 = below ? under : clamp(cy, pad + hh, Math.max(pad + hh, place.h - pad - hh));
    const to = (p: Point) => ({ x: x0 - (p.x - cx) * size, y: y0 + (p.y - cy) * size });

    // ---------- HOW ----------
    const path: Moment[] = [];
    let t = 0;
    const shake = roll() * 6;
    const put = (p: { x: number; y: number }, on: boolean, r: number) => {
      // The arm behind the finger is never quite still.
      path.push({ t, x: p.x + Math.sin(t * 2.1 + shake) * 0.9, y: p.y + Math.sin(t * 1.7 + shake * 2) * 0.9, r, on });
    };
    /** Through the air to the next line, in a small arc. */
    const travel = (to2: { x: number; y: number }, wait: number) => {
      const from = path[path.length - 1];
      if (!from) { t = 0.35; put({ x: to2.x + 6, y: to2.y + 16 }, false, place.finger); t += 0.3; return; }
      t += wait;
      put(from, false, from.r);
      const d = Math.hypot(to2.x - from.x, to2.y - from.y);
      const time = clamp(d / 460, 0.16, 0.6);
      const start = t;
      for (let i = 1; i < 6; i++) {
        const k = i / 6;
        const e = k * k * (3 - 2 * k);
        t = start + time * k;
        put({ x: from.x + (to2.x - from.x) * e, y: from.y + (to2.y - from.y) * e + Math.sin(k * Math.PI) * 7 }, false, from.r);
      }
      t = start + time;
    };

    lines.forEach((line, l) => {
      const n = line.length;
      const pts = line.map(to);
      const gap = l ? clamp((line[0].t - lines[l - 1][lines[l - 1].length - 1].t) * SLOWER, 0.1, 0.7) : 0;
      if (n < 3 || (n - 1) * EVERY < place.finger) {
        if (!has(l, 0)) return;
        travel(pts[0], gap);
        for (let i = 0; i < 5; i++) { put(pts[0], true, place.finger * 1.12); t += 0.06; }
        return;
      }
      const theirs = Math.max(0.12, line[n - 1].t - line[0].t);
      const pace = clamp(((n - 1) * EVERY * size) / (theirs * SLOWER), 60, 430);
      // A hand slows down where the line turns.
      const turn = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 3)];
        const b = pts[Math.min(n - 1, i + 3)];
        const u = Math.atan2(p.y - a.y, p.x - a.x);
        const v = Math.atan2(b.y - p.y, b.x - p.x);
        const bend = i < 3 || i > n - 4 ? 0 : Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) / (3 * EVERY * size);
        return (0.012 + bend) ** (1 / 3);
      });
      const mean = turn.reduce((a, b) => a + b, 0) / n;
      let down = false;
      let first = true;
      for (let i = 0; i < n; i++) {
        const piece = Math.min(count[l] - 1, Math.floor((i / (n - 1)) * count[l]));
        if (!has(l, piece)) {
          // It was here. The finger stays a moment longer, then goes on without it.
          if (down) {
            const wait = 0.24 + 0.34 * roll();
            for (let k = 0; k < 4; k++) { t += wait / 4; put(pts[i - 1], true, place.finger * 1.12); }
            down = false;
          }
          continue;
        }
        if (!down) {
          travel(pts[i], first ? gap : 0.05);
          down = true;
          first = false;
        }
        const end = Math.min(i, n - 1 - i);
        const speed = (pace * mean) / turn[i] * (0.45 + 0.55 * Math.min(1, end / 5));
        // Slow is heavy, and heavy is wide.
        const r = place.finger * clamp(1.14 - speed / 1500, 0.86, 1.14);
        put(pts[i], true, r);
        t += (EVERY * size) / speed;
      }
      if (first) t += gap * 0.5;
    });
    const last = path[path.length - 1];
    t += 0.35;
    if (last) put({ x: last.x + 5, y: last.y + 18 }, false, last.r);

    if (t > LONGEST_S) for (const m of path) m.t *= LONGEST_S / t;
    return {
      kind: "write",
      fog: { x: x0, y: y0, rx: hw * 1.6 + 130, ry: Math.max(hh * 1.35 + 76, (hw + 90) * 0.5) },
      // Under the visitor's word she leaves it alone. In its place she takes it.
      clear: below
        ? { x: x0, y: y0 + hh * 0.3 + 12, rx: hw * 1.35 + 80, ry: hh * 1.25 + 34 }
        : { x: x0, y: y0, rx: hw * 1.45 + 100, ry: hh * 1.5 + 90 },
      path,
    };
  }
}
