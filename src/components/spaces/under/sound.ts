import type { HubAudio } from "../types";
import { clamp, CROSS, smooth } from "./motion";

const DIR = "/sounds/spaces/under/";
/** Loops are cut to be seamless between these two points. */
const LOOP_START = 0.5;
const WATER_PERIOD = 42;
const CHORD_PERIOD = 24;
/** The body comes out of the water this long after surface.mp3 starts. */
export const SURFACE_LEAD_S = 0.62;

const EVERY_MS = 90;

export class UnderSound {
  private loops: AudioScheduledSourceNode[] = [];
  private water: GainNode;
  private dull: BiquadFilterNode;
  private chords: GainNode[];
  private over = false;
  private last = 0;
  private turn = 0;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    const silent = (to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    this.dull = ctx.createBiquadFilter();
    this.dull.type = "lowpass";
    this.dull.frequency.value = 6000;
    this.dull.connect(out);
    this.water = silent(this.dull);
    this.chords = [silent(out), silent(out), silent(out)];
    ["plunge", "surface", "paper-1", "paper-2"].forEach((n) => this.load(n).catch(() => {}));
    this.load("water").then((b) => this.loop([b], [this.water], WATER_PERIOD), () => {});
    // One start for the three, or they are three chords.
    Promise.all([1, 2, 3].map((n) => this.load(`chord-${n}`)))
      .then((b) => this.loop(b, this.chords, CHORD_PERIOD), () => {});
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private loop(buffers: AudioBuffer[], to: GainNode[], period: number) {
    if (this.over) return;
    const { ctx } = this.audio;
    const when = ctx.currentTime + 0.06;
    buffers.forEach((buffer, i) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LOOP_START;
      source.loopEnd = LOOP_START + period;
      source.connect(to[i]);
      source.start(when, LOOP_START);
      this.loops.push(source);
    });
  }

  private async once(name: string, gain: number, { pan = 0, lowpass = 0 } = {}) {
    const { ctx, out } = this.audio;
    // Before the first gesture they would all wait and then play at once.
    if (ctx.state !== "running") return;
    try {
      const asked = ctx.currentTime;
      const buffer = await this.load(name);
      if (this.over || ctx.currentTime - asked > 0.25) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = gain;
      let tail: AudioNode = source.connect(g);
      if (lowpass) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = lowpass;
        tail = tail.connect(f);
      }
      if (pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        tail = tail.connect(p);
      }
      tail.connect(out);
      source.start();
      this.loops.push(source);
    } catch { /* silence is fine */ }
  }

  plunge() { void this.once("plunge", 0.9); }
  surface() { void this.once("surface", 0.8); }
  /** Wet paper, turning. `pan` from -1 to 1. */
  paper(pan: number) {
    void this.once(this.turn++ % 2 ? "paper-2" : "paper-1", 0.34, { pan: pan * 0.6, lowpass: 3200 });
  }

  /** Everything follows the depth. `air` closes it all at the very end. */
  follow(d: number, breath: number, air: number, now: number) {
    if (this.over || now - this.last < EVERY_MS) return;
    this.last = now;
    const { ctx, setRoom } = this.audio;
    const t = ctx.currentTime;
    const under = smooth(CROSS * 0.35, CROSS * 1.1, d);
    const left = 0.3 + 0.7 * air;
    const to = (p: AudioParam, v: number, tau: number) => p.setTargetAtTime(v, t, tau);
    to(this.water.gain, under * (0.85 - 0.3 * d) * (1 + 0.16 * breath) * left, 0.14);
    to(this.dull.frequency, 6000 - 4800 * smooth(0.1, 0.9, d), 0.25);
    to(this.chords[0].gain, 0.75 * smooth(0.1, 0.34, d) * left, 0.3);
    to(this.chords[1].gain, 0.7 * smooth(0.36, 0.62, d) * left, 0.35);
    to(this.chords[2].gain, 0.7 * smooth(0.68, 0.94, d) * left, 0.4);
    // The room: open at the surface, a wall at once, then far away.
    const low = d < CROSS ? 20000 * (900 / 20000) ** under : 900 * (300 / 900) ** smooth(CROSS, 0.6, d);
    setRoom({ gain: 0.8 - 0.22 * under - 0.44 * smooth(CROSS, 1, d), lowpass: low }, 0.22);
  }

  stop() {
    this.over = true;
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.loops.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}
