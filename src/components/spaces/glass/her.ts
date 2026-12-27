import type { Water } from "./drops";
import type { Answer, Memory, Moment } from "./memory";
import type { GlassSound } from "./sound";
import type { Layout, Surface } from "./surface";

/** The visitor has stopped for this long: now it is her turn. */
const LISTEN_S = 1.5;
/** From her breath in to her breath on the glass, and how long that lasts. */
const IN_S = 1.05;
const FOG_S = 1.7;
/** The finger comes while the fog is still settling. */
const FINGER_S = 1.25;
/** If nobody does anything she shows how it is done. Once. */
const ALONE_S = 6.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Everything she does. She answers, she never begins, except once. */
export class Her {
  private at: "rest" | "listen" | "in" | "fog" | "write" = "listen";
  private since: number;
  private answer: Answer | null = null;
  private next = 0;
  private spent = false;
  private shown = false;
  private asked = false;
  private blink = 2.6;
  private lid = 0;
  /** What the picture needs to know. */
  lids = 0;
  chest = 0;
  tip = { x: 0, y: 0, on: 0 };

  constructor(
    private memory: Memory,
    private surface: Surface,
    private water: Water,
    private sound: GlassSound,
    now: number
  ) {
    this.since = now;
  }

  get writing() { return this.at === "write"; }

  /** The visitor touches the glass: she stops, wherever she is. */
  hush(now: number) {
    this.at = "rest";
    this.since = now;
    this.shown = true;
    this.answer = null;
    this.sound.finger("hers", 0);
  }

  /** The finger has left. If it asked for something, she listens. */
  listen(now: number) {
    this.at = "listen";
    this.asked = true;
    this.since = now;
  }

  /** The glass changed size: what she was doing no longer fits it. */
  startOver(now: number) {
    if (this.at === "rest" || this.at === "listen") return;
    this.sound.finger("hers", 0);
    this.answer = null;
    this.since = now;
    // What has cost a step is not given twice.
    this.at = this.spent ? "rest" : "listen";
  }

  private place(layout: Layout) {
    return { w: layout.pane.w, h: layout.pane.h, finger: layout.finger };
  }

  /** One breath and one small movement of a finger, so that it can be copied. */
  private show(layout: Layout): Answer {
    const { w, h } = layout.pane;
    const x = w * (w > h ? 0.34 : 0.42);
    const y = h * 0.66;
    const small = Math.min(w, h) * 0.32;
    const path: Moment[] = [{ t: 0.1, x: x + 34, y: y + 30, r: layout.finger, on: false }];
    for (let i = 0; i <= 24; i++) {
      const k = i / 24;
      path.push({ t: 0.7 + k * 1.3, x: x + 26 - 52 * k, y: y + Math.sin(k * Math.PI) * 12 - 4, r: layout.finger, on: true });
    }
    path.push({ t: 2.5, x: x - 32, y: y + 16, r: layout.finger, on: false });
    const fog = { x, y, rx: small, ry: small * 0.8 };
    return { kind: "write", fog, clear: fog, path };
  }

  step(now: number, dt: number, layout: Layout) {
    const t = now - this.since;
    let shut = 0;
    let breath = 0.5 + 0.5 * Math.sin(now * 1.35);

    if (this.at === "listen" && this.asked && t > LISTEN_S) this.begin(now, this.memory.answer(this.place(layout)));
    else if (this.at === "listen" && !this.asked && !this.shown && t > ALONE_S) {
      this.shown = true;
      this.begin(now, this.show(layout));
      // It is not one of her answers.
      this.spent = true;
    } else if (this.at === "in") {
      // She closes her eyes to breathe in, and to remember.
      shut = 1;
      breath = 1.5;
      if (t > IN_S) { this.at = "fog"; this.since = now; this.sound.exhale(); }
    }

    if (this.answer && (this.at === "fog" || this.at === "write")) {
      const f = this.answer.fog;
      const out = now - this.since + (this.at === "write" ? FINGER_S : 0);
      if (this.at === "fog") shut = out < 0.5 ? 1 : 0;
      if (out < FOG_S) {
        breath = 1.5 - 1.6 * clamp(out / FOG_S, 0, 1);
        const grow = 0.45 + 0.55 * Math.min(1, out / 0.9);
        this.surface.blow({ side: "hers", x: f.x, y: f.y, rx: f.rx * grow, ry: f.ry * grow, rate: 1.05 });
        // Her warmth goes through the glass and clears the visitor's side.
        const c = this.answer.clear;
        const warm = { x: c.x, y: c.y, rx: c.rx * grow, ry: c.ry * grow, rate: 0.95 };
        this.surface.dry(warm);
        this.water.dry(warm, dt);
      } else if (this.at === "write") {
        // Her face stays near the glass while she writes, and keeps it white.
        this.surface.blow({ side: "hers", x: f.x, y: f.y, rx: f.rx, ry: f.ry, rate: 0.14, gentle: true });
      }
      if (this.at === "fog" && out > FINGER_S && this.answer.path.length) {
        this.at = "write";
        this.since = now;
        this.next = 0;
      } else if (this.at === "fog" && out > FOG_S + 0.4) this.rest(now);
    }
    if (this.at === "write") this.write(now - this.since, now);
    else this.tip.on *= Math.exp(-dt * 9);

    // ---------- HER EYES ----------
    this.blink -= dt;
    if (this.blink < -0.24) this.blink = 3.4 + Math.random() * 4.5;
    const wink = this.blink < 0 ? 1 : 0;
    // While she writes she looks at her finger, so a little down.
    const want = Math.max(shut, wink, this.at === "write" ? 0.34 : 0);
    this.lid += (want - this.lid) * (1 - Math.exp(-dt * (wink ? 21 : shut ? 3.6 : 5)));
    this.lids = this.lid < 0.01 ? 0 : this.lid;
    this.chest += (breath - this.chest) * (1 - Math.exp(-dt * 2.4));
  }

  private begin(now: number, answer: Answer) {
    this.answer = answer;
    this.asked = false;
    this.spent = false;
    this.at = "in";
    this.since = now;
    this.sound.inhale();
  }

  private rest(now: number) {
    this.at = "rest";
    this.since = now;
    this.answer = null;
    this.sound.finger("hers", 0);
  }

  private write(t: number, now: number) {
    const path = this.answer?.path;
    if (!path) return;
    let speed = 0;
    while (this.next < path.length && path[this.next].t <= t) {
      const b = path[this.next];
      const a = path[this.next - 1];
      if (b.on) {
        if (!this.spent) { this.spent = true; this.memory.spend(); }
        const from = a?.on ? a : b;
        this.surface.mark("hers", from.x, from.y, from.r, b.x, b.y, b.r);
      }
      this.next++;
    }
    const a = path[Math.max(0, this.next - 1)];
    const b = path[Math.min(path.length - 1, this.next)];
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
    this.tip.x = a.x + (b.x - a.x) * k;
    this.tip.y = a.y + (b.y - a.y) * k;
    if (a.on && b.on && b.t > a.t) speed = Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t);
    // In the air it is only a shadow behind the fog.
    this.tip.on += ((a.on ? 1 : 0.42) - this.tip.on) * 0.16;
    this.sound.finger("hers", speed);
    if (this.next >= path.length) this.rest(now);
  }
}
