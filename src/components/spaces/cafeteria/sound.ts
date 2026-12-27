import type { HubAudio } from "../types";
import { LATCH } from "./sensor";

const DIR = "/sounds/spaces/cafeteria/";
/** Loops are cut to be seamless between these two points. */
const LOOP_START = 0.5;
const PERIOD = { ballast: 21, fridge: 30, snow: 42 };
type Loop = keyof typeof PERIOD;

/** When the tube holds, in each of the three files, in seconds. */
const HOLDS = { "tube-on-1": 0.74, "tube-on-2": 0.43, "tube-on-3": 0.17 };

const EVERY_MS = 90;

/** The hub, from the other side of its own wall. */
const BEHIND = { gain: 0.24, lowpass: 750, highpass: 50 };
const FORGOTTEN = { gain: 0.05, lowpass: 420, highpass: 50 };

type Shot = { gain: number; delay?: number; offset?: number; duration?: number; rate?: number; lowpass?: number };

export class CafeteriaSound {
  private playing: AudioScheduledSourceNode[] = [];
  private gains: Record<Loop, GainNode>;
  private over = false;
  private last = 0;
  private turn = 0;
  private dark = false;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    const loop = (name: Loop) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(out);
      this.load(name).then((buffer) => {
        if (this.over) return;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = LOOP_START;
        source.loopEnd = LOOP_START + PERIOD[name];
        source.connect(g);
        source.start(0, LOOP_START);
        this.playing.push(source);
      }, () => { /* silence is fine */ });
      return g;
    };
    this.gains = { ballast: loop("ballast"), fridge: loop("fridge"), snow: loop("snow") };
    ["paper-tear", "paper-back", "tube-on-1", "tube-on-2", "tube-on-3", "tube-off-1", "tube-off-2", "tube-off-3"]
      .forEach((n) => this.load(n).catch(() => {}));
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private async once(name: string, { gain, delay = 0, offset = 0, duration, rate = 1, lowpass }: Shot, late = 0.3) {
    const { ctx, out } = this.audio;
    // Before the first gesture they would all wait and then play at once.
    if (ctx.state !== "running") return;
    try {
      const when = ctx.currentTime + delay;
      const buffer = await this.load(name);
      if (this.over || ctx.currentTime - when > late) return;
      const at = Math.max(when, ctx.currentTime);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = gain;
      let tail: AudioNode = source.connect(g);
      if (lowpass) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = lowpass;
        tail = tail.connect(f);
      }
      tail.connect(out);
      source.start(at, offset);
      if (duration) {
        g.gain.setValueAtTime(gain, at + duration * 0.5);
        g.gain.linearRampToValueAtTime(0, at + duration);
        source.stop(at + duration + 0.05);
      }
      this.playing.push(source);
    } catch { /* silence is fine */ }
  }

  /** Through the paper. */
  enter(seconds: number, quiet: boolean) {
    this.audio.setRoom(BEHIND, seconds);
    if (!quiet) void this.once("paper-tear", { gain: 0.6 }, 0.6);
  }

  /** Somebody comes and stops, while the tubes are still too loud to notice. */
  steps() { void this.once("steps-snow", { gain: 0.5 }, 3); }

  /** The last tube, on arrival. */
  strike(delay: number) { void this.once("tube-on-1", { gain: 0.3, delay }); }

  off(row: number) {
    const name = `tube-off-${(this.turn++ % 3) + 1}`;
    void this.once(name, { gain: 0.5 - 0.05 * row, lowpass: 9000 - 1700 * row });
  }

  on(rows: number[], quiet: boolean) {
    if (quiet) {
      void this.once("tube-on-3", { gain: 0.14, lowpass: 2500 });
      return;
    }
    // One for each row, set so that it is heard to hold when it does.
    const files = ["tube-on-2", "tube-on-3", "tube-on-3", "tube-on-2"] as const;
    rows.forEach((row, n) => {
      const name = files[n];
      const delay = Math.max(0, LATCH[n] - HOLDS[name]);
      void this.once(name, { gain: 0.34 - 0.04 * row, delay, rate: n > 1 ? 0.96 : 1 });
    });
  }

  /** The paper answers a hand. */
  touch() { void this.once("paper-back", { gain: 0.4, duration: 0.36 }, 0.15); }

  /** Out again. The last sound is the strip falling back on the wall. */
  leave(seconds: number, quiet: boolean) {
    this.audio.setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    if (!quiet) void this.once("paper-back", { gain: 0.55, delay: Math.max(0, seconds - 0.55) });
  }

  /**
   * The hum follows the light. `here` is 0 on the wall and 1 in the room,
   * `dark` how many seconds it has been dark, or a negative number.
   */
  follow(rows: number[], here: number, dark: number, now: number) {
    if (this.over || now - this.last < EVERY_MS) return;
    this.last = now;
    const t = this.audio.ctx.currentTime;
    const to = (name: Loop, v: number, tau: number) => this.gains[name].gain.setTargetAtTime(v * here, t, tau);
    const sum = rows.reduce((a, b) => a + b, 0) / 4;
    to("ballast", sum < 0.02 ? 0 : 0.85 * sum ** 0.75, 0.07);
    // Near the end it is alone, and louder for it, as in any kitchen at night.
    to("fridge", dark < 0 ? 0.55 : dark < 1.5 ? 0.7 : 0.3, dark < 0 ? 0.5 : 1.4);
    to("snow", dark > 1.5 ? 1.25 : 0, dark > 0 ? 2.2 : 0.35);
    const night = dark > 0;
    if (night !== this.dark && here === 1) {
      this.dark = night;
      this.audio.setRoom(night ? FORGOTTEN : BEHIND, night ? 3 : 1.2);
    }
  }

  stop() {
    this.over = true;
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.playing.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}
