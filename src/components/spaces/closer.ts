/**
 * A thing the hand rests on comes closer. Passing over it does nothing: it
 * waits until the hand slows down. Then the thing rises from where it lies,
 * the room goes out of focus, and its sound with it, as when one looks at
 * something for good. Only for a mouse. A finger opens what it touches.
 */
import type { HubAudio } from "./types";
import { inkOf } from "./pages/surfaces";

const DIR = "/next/image/spaces/";
const SOUND = "/sounds/PageON.mp3";
const LOUD = 0.32;
const PAPER = 740 / 1050;
/** The hand has to rest that long, and is not resting above this speed, in pixels a millisecond. */
const REST_MS = 260;
const MOVING = 0.22;
const RISE_MS = 620;
const FALL_MS = 380;
/** The way from the thing to the middle of the window that it comes. */
const TO_MIDDLE = 0.42;
const BLUR = 5;
/** What is left of the sound of the room meanwhile, in hertz. */
const DULL = 420;
const OPEN = 20000;
const EASE = "cubic-bezier(.22,.7,.2,1)";

type Thing = {
  /** Width by height. */
  ratio: number;
  /** Of the height of the window, and of its width at most. */
  high: number;
  turn: number;
  /** One over the other. The second one is ink: an amount, white on black. */
  pictures: string[];
};
export const NEAR = {
  note: { ratio: PAPER, high: 0.42, turn: -4, pictures: [`${DIR}cafeteria/foot/note-near.webp`] },
  carnet: { ratio: 1100 / 801, high: 0.36, turn: 2, pictures: [`${DIR}pages/carnet-near.webp`] },
} satisfies Record<string, Thing>;
export const nearPage = (page: number, turn = 3): Thing => ({
  ratio: PAPER, high: 0.42, turn, pictures: [`${DIR}pages/sheet.webp`, inkOf(page)],
});

type Point = { x: number; y: number };

/** The ears: everything a place plays goes through here, and can be heard from further away. */
export class Ears {
  readonly audio: HubAudio;
  private pass: BiquadFilterNode;
  constructor(audio: HubAudio) {
    const { ctx, out } = audio;
    const into = ctx.createGain();
    this.pass = ctx.createBiquadFilter();
    this.pass.type = "lowpass";
    this.pass.frequency.value = OPEN;
    this.pass.Q.value = 0.4;
    into.connect(this.pass).connect(out);
    this.audio = { ...audio, out: into };
  }
  dull(on: boolean, seconds: number) {
    const { frequency } = this.pass;
    const now = this.audio.ctx.currentTime;
    frequency.cancelScheduledValues(now);
    frequency.setValueAtTime(frequency.value, now);
    // Even steps for the ear, not for the numbers.
    frequency.exponentialRampToValueAtTime(on ? DULL : OPEN, now + seconds);
  }
}

export class Closer {
  private box = document.createElement("div");
  private now = "";
  private last: HTMLElement | null = null;
  private low = "";
  private next: { name: string; thing: () => Thing; at: Point; t: number; timer: number } | null = null;

  constructor(
    private host: HTMLElement, private room: HTMLElement, private audio: HubAudio, private ears: Ears, private reduced: boolean,
  ) {
    this.box.setAttribute("aria-hidden", "true");
    this.box.dataset.closer = "";
    this.box.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:1;overflow:hidden";
    host.appendChild(this.box);
  }

  /** At every move of the hand: what is under it, by any name that is its own, and where the hand is. */
  show(name: string | null, thing?: () => Thing, at: Point = { x: 0, y: 0 }) {
    if (!name || !thing) {
      this.forget();
      this.fall();
      return;
    }
    if (name === this.now) return;
    this.fall();
    const t = performance.now();
    const was = this.next?.name === name ? this.next : null;
    const fast = !was || Math.hypot(at.x - was.at.x, at.y - was.at.y) / Math.max(1, t - was.t) > MOVING;
    if (was && !fast) {
      was.at = at;
      was.t = t;
      return;
    }
    this.forget();
    this.next = { name, thing, at, t, timer: window.setTimeout(this.rise, REST_MS) };
  }

  /** At once, without a way back: one goes somewhere. */
  drop() {
    this.forget();
    this.fall(true);
  }

  private forget() {
    if (this.next) clearTimeout(this.next.timer);
    this.next = null;
  }

  private rise = () => {
    const { next } = this;
    if (!next) return;
    this.next = null;
    this.now = next.name;
    const { ratio, high, turn, pictures } = next.thing();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = Math.min(high * vh, (0.7 * vw) / ratio);
    const w = h * ratio;
    // Near where it lies, and all of it in the window.
    const inside = (v: number, size: number, end: number) => Math.min(end - size / 2 - end * 0.04, Math.max(size / 2 + end * 0.04, v));
    const x = inside(next.at.x + (vw / 2 - next.at.x) * TO_MIDDLE, w, vw);
    const y = inside(next.at.y + (vh / 2 - next.at.y) * TO_MIDDLE, h, vh);
    const it = document.createElement("div");
    it.style.cssText =
      `position:absolute;left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;isolation:isolate;` +
      "filter:brightness(.88) saturate(.78) drop-shadow(0 1.8vh 3vh rgba(0,0,0,.42));will-change:transform,opacity";
    pictures.forEach((src, i) => {
      const img = new Image();
      img.alt = "";
      img.src = src;
      img.style.cssText = `position:absolute;inset:0;width:100%;height:100%;${i ? "filter:invert(1);mix-blend-mode:multiply" : ""}`;
      it.append(img);
    });
    this.low = this.reduced
      ? `rotate(${turn}deg)`
      : `translate(${next.at.x - x}px,${next.at.y - y}px) scale(.24) rotate(${turn * 2.4}deg)`;
    it.style.transform = this.low;
    it.style.opacity = "0";
    this.box.append(it);
    this.last = it;
    void it.offsetWidth;
    it.style.transition = `transform ${RISE_MS}ms ${EASE},opacity ${RISE_MS * 0.55}ms ease`;
    it.style.transform = `rotate(${turn}deg)`;
    it.style.opacity = "1";
    this.room.style.transition = `filter ${RISE_MS}ms ease`;
    this.room.style.filter = `blur(${BLUR}px)`;
    this.host.dataset.near = this.now;
    this.ears.dull(true, RISE_MS / 1000);
    void this.sound(this.now);
  };

  private fall(atOnce = false) {
    if (!this.now) return;
    const it = this.last;
    this.now = "";
    this.last = null;
    delete this.host.dataset.near;
    this.room.style.transition = atOnce ? "none" : `filter ${FALL_MS}ms ease`;
    this.room.style.filter = "none";
    this.ears.dull(false, FALL_MS / 1000);
    if (!it) return;
    if (atOnce) { it.remove(); return; }
    it.style.transition = `transform ${FALL_MS}ms ease-in,opacity ${FALL_MS}ms ease-in`;
    it.style.transform = this.low;
    it.style.opacity = "0";
    window.setTimeout(() => it.remove(), FALL_MS + 30);
  }

  private async sound(name: string) {
    const { ctx, out } = this.audio;
    if (ctx.state !== "running") return;
    try {
      const buffer = await this.audio.load(SOUND);
      if (this.now !== name) return;
      const source = ctx.createBufferSource();
      const quiet = ctx.createGain();
      quiet.gain.value = LOUD;
      source.buffer = buffer;
      source.connect(quiet).connect(out);
      source.start();
    } catch { /* silence is fine */ }
  }

  dispose() {
    this.drop();
    this.box.remove();
  }
}
