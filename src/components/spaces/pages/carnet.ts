/**
 * The open book on the table, seen from above, and the pen in one's hand. It
 * covers the place one is in, like a lost page. A page is written on by
 * pressing, its lower outer corner turns it, and beside the book is the way
 * back. In a narrow window one page at a time.
 */
import { depth } from "@/components/hub/version";
import { FULL, here, type Leaf, type Shelf } from "./book";
import { ink, PAGE, type Stroke } from "./pen";

const PICTURE = "/next/image/spaces/pages/carnet.webp";
/** The picture is 48 by 32 cm, the fold in its middle. */
const VIEW = { w: 48, h: 32 } as const;
const LEAF = { w: 14.8, h: 21 } as const;
/** The corner that turns the page, in centimetres. */
const CORNER = 2.1;
const CUT_MS = 330;
const MOVED = 14;

export class Carnet {
  private root = document.createElement("div");
  private table = document.createElement("canvas");
  private paper = document.createElement("canvas");
  private image: HTMLImageElement | null = null;
  private leaves: Leaf[] = [];
  /** The left of the two open pages, or the one that is seen. */
  private at = 0;
  private on = false;
  private since = 0;
  /** Where the picture is on the window: pixels for a centimetre, and the fold. */
  private k = 1;
  private x = 0;
  private y = 0;
  private narrow = false;
  private line: null | { id: number; stroke: Stroke; leaf: number; side: number; t: number; drawn: number } = null;

  constructor(host: HTMLElement, private shelf: Shelf = here) {
    const all = "position:absolute;inset:0;width:100%;height:100%;";
    this.root.dataset.carnet = "";
    this.root.style.cssText = `${all}display:none;background:#000;z-index:4;touch-action:none;transition:opacity .09s linear`;
    this.table.style.cssText = `${all}transition:opacity .09s linear`;
    this.paper.style.cssText = `${all}mix-blend-mode:multiply;transition:opacity .09s linear`;
    this.root.append(this.table, this.paper);
    host.appendChild(this.root);
    this.root.addEventListener("pointerdown", this.down);
    this.root.addEventListener("pointermove", this.move);
    this.root.addEventListener("pointerup", this.lift);
    this.root.addEventListener("pointercancel", this.lift);
  }

  get isOpen() { return this.on; }

  open() {
    if (this.on) return;
    this.on = true;
    this.since = performance.now();
    this.leaves = this.shelf.read();
    // It opens where the last one wrote.
    this.at = Math.max(0, this.leaves.length - 1);
    const query = new URLSearchParams(window.location.search);
    query.set("page", "carnet");
    window.history.pushState({ steps: depth() + 1 }, "", `${window.location.pathname}?${query}`);
    window.addEventListener("popstate", this.popped);
    window.addEventListener("keydown", this.key, true);
    window.addEventListener("resize", this.layout);
    this.root.style.display = "block";
    this.root.style.opacity = "1";
    this.table.style.opacity = this.paper.style.opacity = "0";
    const image = this.image ?? new Image();
    if (!this.image) image.src = PICTURE;
    image.decode().then(() => {
      this.image = image;
      const wait = Math.max(0, CUT_MS - (performance.now() - this.since));
      setTimeout(() => {
        if (!this.on) return;
        this.layout();
        this.table.style.opacity = this.paper.style.opacity = "1";
      }, wait);
    }, () => this.back());
  }

  private back() {
    if (new URLSearchParams(window.location.search).get("page") !== null) window.history.back();
    else this.close();
  }
  private popped = () => {
    if (new URLSearchParams(window.location.search).get("page") === null) this.close();
  };
  private key = (e: KeyboardEvent) => {
    const turn = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!turn && e.key !== "Escape") return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (turn) this.turn(turn);
    else this.back();
  };

  private close() {
    if (!this.on) return;
    this.finish();
    this.on = false;
    window.removeEventListener("popstate", this.popped);
    window.removeEventListener("keydown", this.key, true);
    window.removeEventListener("resize", this.layout);
    this.table.style.opacity = this.paper.style.opacity = "0";
    setTimeout(() => { if (!this.on) this.root.style.opacity = "0"; }, CUT_MS);
    setTimeout(() => { if (!this.on) this.root.style.display = "none"; }, CUT_MS + 100);
  }

  // ---------- WHERE THINGS ARE ----------
  private layout = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const narrow = vw < vh * 0.95;
    if (narrow !== this.narrow && !narrow) this.at -= this.at % 2;
    this.narrow = narrow;
    if (!narrow) this.at -= this.at % 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cover = Math.max(vw / VIEW.w, vh / VIEW.h);
    this.k = narrow
      ? Math.max(vh / VIEW.h, Math.min((vw * 0.95) / LEAF.w, (vh * 0.86) / LEAF.h))
      : Math.max(cover, Math.min((vw * 0.92) / (LEAF.w * 2), (vh * 0.93) / LEAF.h));
    this.y = vh / 2;
    this.x = vw / 2 + (narrow ? (this.at % 2 ? -1 : 1) * (LEAF.w / 2) * this.k : 0);
    for (const c of [this.table, this.paper]) {
      c.width = Math.round(vw * dpr);
      c.height = Math.round(vh * dpr);
    }
    const ctx = this.table.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = "high";
    if (this.image) ctx.drawImage(this.image, this.x - (VIEW.w / 2) * this.k, this.y - (VIEW.h / 2) * this.k, VIEW.w * this.k, VIEW.h * this.k);
    this.redraw();
  };

  private sides() { return this.narrow ? [this.at % 2] : [0, 1]; }
  private leafOf(side: number) { return this.at - (this.at % 2) + side; }

  /** The pen writes on this side now. */
  private onto(side: number) {
    const ctx = this.paper.getContext("2d")!;
    const dpr = this.paper.width / window.innerWidth;
    ctx.setTransform(dpr, 0, 0, dpr, dpr * (this.x - (side ? 0 : LEAF.w * this.k)), dpr * (this.y - (LEAF.h / 2) * this.k));
    return ctx;
  }
  private get unit() { return (LEAF.w * this.k) / PAGE.w; }

  private redraw() {
    const ctx = this.paper.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.paper.width, this.paper.height);
    for (const side of this.sides()) {
      const on = this.onto(side);
      for (const s of this.leaves[this.leafOf(side)] ?? []) ink(on, s, this.unit);
    }
  }

  /** On which page, and where on it, in centimetres. */
  private find(e: PointerEvent) {
    const cx = (e.clientX - this.x) / this.k;
    const side = cx < 0 ? 0 : 1;
    const x = side ? cx : cx + LEAF.w;
    const y = (e.clientY - this.y) / this.k + LEAF.h / 2;
    const inside = x > 0 && x < LEAF.w && y > 0 && y < LEAF.h && this.sides().includes(side);
    const corner = inside && y > LEAF.h - CORNER && (side ? x > LEAF.w - CORNER : x < CORNER);
    return { side, x, y, inside, corner };
  }

  // ---------- THE HAND ----------
  private turn(way: number) {
    const by = this.narrow ? 1 : 2;
    const to = this.at + way * by;
    // There is always one empty page after the last, and the book has an end.
    const end = Math.min(FULL.leaves - 1, this.leaves.length + (this.narrow ? 0 : 1));
    if (to < 0 || to > end) return;
    this.finish();
    this.at = to;
    this.paper.style.opacity = "0";
    setTimeout(() => {
      if (!this.on) return;
      this.layout();
      this.paper.style.opacity = "1";
    }, 130);
  }

  private down = (e: PointerEvent) => {
    e.stopPropagation();
    if (this.line || e.button > 0 || performance.now() - this.since < CUT_MS + 150) return;
    const it = this.find(e);
    if (it.corner) { this.turn(it.side ? 1 : -1); return; }
    if (!it.inside) { this.back(); return; }
    const leaf = this.leafOf(it.side);
    if (leaf >= FULL.leaves || (this.leaves[leaf]?.length ?? 0) >= FULL.strokes) return;
    this.root.setPointerCapture(e.pointerId);
    this.line = { id: e.pointerId, stroke: [...this.point(it), 0], leaf, side: it.side, t: e.timeStamp, drawn: 0 };
    ink(this.onto(it.side), this.line.stroke, this.unit);
  };

  private point({ x, y }: { x: number; y: number }): [number, number] {
    const on = (v: number, end: number) => Math.round(Math.min(end, Math.max(0, v)));
    return [on((x / LEAF.w) * PAGE.w, PAGE.w), on((y / LEAF.h) * PAGE.h, PAGE.h)];
  }

  private move = (e: PointerEvent) => {
    e.stopPropagation();
    const { line } = this;
    if (!line) {
      if (e.pointerType === "mouse") {
        const it = this.find(e);
        this.root.style.cursor = it.inside && !it.corner ? NIB : "pointer";
      }
      return;
    }
    if (e.pointerId !== line.id) return;
    const between = e.getCoalescedEvents?.() ?? [];
    for (const m of between.length ? between : [e]) {
      if (line.stroke.length >= FULL.points) break;
      // On its own page, wherever the hand goes.
      const cx = (m.clientX - this.x) / this.k + (line.side ? 0 : LEAF.w);
      const [x, y] = this.point({ x: cx, y: (m.clientY - this.y) / this.k + LEAF.h / 2 });
      const n = line.stroke.length;
      if (Math.hypot(x - line.stroke[n - 3], y - line.stroke[n - 2]) < MOVED) continue;
      line.stroke.push(x, y, Math.min(999, Math.max(1, Math.round(m.timeStamp - line.t))));
      line.t = m.timeStamp;
    }
    // The last bit waits: its curve depends on the point after it.
    const ready = line.stroke.length / 3 - 1;
    if (ready <= line.drawn) return;
    ink(this.onto(line.side), line.stroke.slice(0, ready * 3), this.unit, Math.max(1, line.drawn));
    line.drawn = ready;
  };

  private lift = (e: PointerEvent) => {
    e.stopPropagation();
    if (this.line?.id === e.pointerId) this.finish();
  };

  /** The line is done: it is drawn whole, and kept. */
  private finish() {
    const { line } = this;
    if (!line) return;
    this.line = null;
    ink(this.onto(line.side), line.stroke, this.unit, Math.max(1, line.drawn));
    while (this.leaves.length <= line.leaf) this.leaves.push([]);
    this.leaves[line.leaf].push(line.stroke);
    this.shelf.write(this.leaves);
  }

  dispose() {
    this.close();
    this.root.remove();
  }
}

/** A thin black pen, its point where one writes. */
const NIB = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><path d="M2 42l3-9 4 4z" fill="#333"/><path d="M5 33L33 3q3-2 6 1t1 6L9 37z" fill="#111" stroke="#555" stroke-width=".8"/></svg>',
)}") 2 42, crosshair`;
