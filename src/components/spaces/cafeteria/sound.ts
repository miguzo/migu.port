import type { HubAudio } from "../types";

const DIR = "/sounds/spaces/cafeteria/";

/**
 * One piece, once, and nothing else in the room. It is streamed: decoded, six
 * minutes would weigh 130 MB. Without the file the room is silent.
 */
export class CafeteriaSound {
  private track = new Audio();
  private gain: GainNode;
  private wanted = false;
  private over = false;
  private lock: WakeLockSentinel | null = null;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    this.gain = ctx.createGain();
    this.gain.connect(out);
    this.track.preload = "auto";
    this.track.src = `${DIR}track.m4a`;
    ctx.createMediaElementSource(this.track).connect(this.gain);
    this.track.addEventListener("playing", this.stayAwake);
    this.track.addEventListener("ended", this.letSleep);
    this.track.addEventListener("error", this.letSleep);
    ctx.addEventListener("statechange", this.play);
    // Opened by its address, sound may have to wait for a first gesture.
    window.addEventListener("pointerup", this.play);
    window.addEventListener("keydown", this.play);
    document.addEventListener("visibilitychange", this.stayAwake);
    this.load("paper-tear").catch(() => {});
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
    if (!this.wanted || this.over || !track.paused || track.ended || track.error) return;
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

  private letSleep = () => {
    this.lock?.release().catch(() => {});
    this.lock = null;
  };

  /** Through the paper. The hub is gone before the piece begins. */
  enter(seconds: number, quiet: boolean) {
    this.audio.setRoom({ gain: 0 }, seconds);
    if (!quiet) void this.paper("paper-tear", 0.6);
  }

  begin() {
    if (this.wanted) return;
    this.wanted = true;
    this.play();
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
