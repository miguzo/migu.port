import type { HubAudio } from "../types";

const DIR = "/sounds/spaces/cafeteria/";
/** Not every browser has it. The same piece lies there as mp3 too. */
const AAC = 'audio/mp4; codecs="mp4a.40.2"';
/** With the light the piece comes back, this long after the touch, and slowly. */
const BACK_S = 3.75;
const RISE_TAU = 1.6;
/** The piece is a quiet file: 5 dB more, and it stays under the room. */
const LOUD = 1.8;

/**
 * One piece, once, and nothing else in the room. It is streamed: decoded, six
 * minutes would weigh 130 MB. Without the file the room is silent.
 */
export class CafeteriaSound {
  private track = new Audio();
  private gain: GainNode;
  private wanted = false;
  private over = false;
  private dark = false;
  private again = 0;
  private lock: WakeLockSentinel | null = null;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    this.gain = ctx.createGain();
    const loud = ctx.createGain();
    loud.gain.value = LOUD;
    // Only its few highest peaks touch this. Without it they would crack.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -4;
    limit.knee.value = 2;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    this.gain.connect(loud).connect(limit).connect(out);
    this.track.preload = "auto";
    this.track.src = `${DIR}${this.track.canPlayType(AAC) ? "track.m4a" : "track.mp3"}`;
    ctx.createMediaElementSource(this.track).connect(this.gain);
    this.track.addEventListener("playing", this.stayAwake);
    this.track.addEventListener("ended", this.letSleep);
    this.track.addEventListener("error", this.other);
    ctx.addEventListener("statechange", this.play);
    // Opened by its address, sound may have to wait for a first gesture.
    window.addEventListener("pointerup", this.play);
    window.addEventListener("keydown", this.play);
    document.addEventListener("visibilitychange", this.stayAwake);
    this.load("paper-back").catch(() => {});
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private async paper(name: string, volume: number, delay = 0) {
    const { ctx, out } = this.audio;
    if (ctx.state !== "running") return;
    try {
      const when = ctx.currentTime + delay;
      const buffer = await this.load(name);
      if (this.over || ctx.currentTime - when > 0.4) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = volume;
      source.connect(g).connect(out);
      source.start(Math.max(when, ctx.currentTime));
    } catch { /* silence is fine */ }
  }

  private play = () => {
    const { track } = this;
    if (!this.wanted || this.over || this.dark || this.again || !track.paused || track.ended || track.error) return;
    if (this.audio.ctx.state !== "running") return;
    track.play().catch(() => { /* asked again at the next gesture */ });
  };

  /** While it plays, the screen stays on: a phone that sleeps cuts it. */
  private stayAwake = async () => {
    const { track } = this;
    if (this.over || track.paused || track.ended || document.hidden) return;
    if (this.lock && !this.lock.released) return;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (this.over || track.ended) void lock.release();
      else this.lock = lock;
    } catch { /* refused, or not known here */ }
  };

  /** It said it could, and could not: the other file, from the beginning. */
  private other = () => {
    this.letSleep();
    if (this.over || !this.track.src.endsWith(".m4a")) return;
    this.track.src = `${DIR}track.mp3`;
    this.play();
  };

  private letSleep = () => {
    this.lock?.release().catch(() => {});
    this.lock = null;
  };

  /** Through the paper, which the hub lets tear. It is gone before the piece begins. */
  enter(seconds: number) {
    this.audio.setRoom({ gain: 0, lowpass: 500 }, seconds);
  }

  begin() {
    if (this.wanted) return;
    this.wanted = true;
    this.play();
  }

  /** It stops with the light, and goes on from there when the light is back. */
  light(on: boolean) {
    const { ctx } = this.audio;
    window.clearTimeout(this.again);
    this.again = 0;
    this.dark = !on;
    this.gain.gain.cancelScheduledValues(ctx.currentTime);
    if (!on) {
      // Short enough to be a stop, long enough not to click.
      this.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
      this.again = window.setTimeout(() => {
        this.again = 0;
        this.track.pause();
        this.letSleep();
      }, 40);
      return;
    }
    this.track.pause();
    this.gain.gain.setValueAtTime(0, ctx.currentTime);
    this.again = window.setTimeout(() => {
      this.again = 0;
      this.gain.gain.setTargetAtTime(1, ctx.currentTime, RISE_TAU);
      this.play();
    }, BACK_S * 1000);
  }

  /** Where the piece is, in seconds. Null when it is not heard. */
  time() {
    return this.dark || this.track.paused || this.track.ended ? null : this.track.currentTime;
  }

  /** 1 while it plays. */
  level() {
    return this.track.paused || this.track.ended ? 0 : 1;
  }

  /** Out again. The last sound is the strip falling back on the wall. */
  leave(seconds: number, quiet: boolean) {
    const { ctx } = this.audio;
    this.audio.setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    this.gain.gain.setTargetAtTime(0, ctx.currentTime, seconds / 5);
    this.letSleep();
    if (!quiet) void this.paper("paper-back", 0.55, Math.max(0, seconds - 0.55));
  }

  stop() {
    this.over = true;
    window.clearTimeout(this.again);
    this.letSleep();
    this.audio.ctx.removeEventListener("statechange", this.play);
    window.removeEventListener("pointerup", this.play);
    window.removeEventListener("keydown", this.play);
    document.removeEventListener("visibilitychange", this.stayAwake);
    // The hub is fading `out` at this very moment. Let it, then stop.
    setTimeout(() => {
      this.track.pause();
      this.track.removeAttribute("src");
      this.track.load();
      this.gain.disconnect();
    }, 700);
  }
}
