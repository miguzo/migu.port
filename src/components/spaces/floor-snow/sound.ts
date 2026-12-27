import type { HubAudio } from "../types";

const DIR = "/sounds/spaces/floor-snow/";
/** Loops are cut to be seamless from here, over a whole number of seconds. */
const LOOP_START = 0.5;

/** The hub, heard from the other side of the glass. */
const BEHIND = { gain: 0.2, lowpass: 620, highpass: 70 };
/** The same, by somebody with a hand and an ear close to it. */
const CLOSER = { gain: 0.32, lowpass: 1250, highpass: 60 };

/** Any of the three files may be missing. That one is then silent. */
export class SnowSound {
  private playing: AudioScheduledSourceNode[] = [];
  private air: GainNode;
  private over = false;

  constructor(private audio: HubAudio) {
    this.air = audio.ctx.createGain();
    this.air.gain.value = 0;
    this.air.connect(audio.out);
    this.load("step-in").catch(() => {});
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private async step(name: string) {
    const { ctx, out } = this.audio;
    try {
      const asked = ctx.currentTime;
      const buffer = await this.load(name);
      // Too late, it would belong to nothing.
      if (this.over || ctx.currentTime - asked > 0.6) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(out);
      source.start();
      this.playing.push(source);
    } catch { /* silence is fine */ }
  }

  /** The visitor moves back, and is outside. */
  out(seconds: number, quiet: boolean) {
    const { ctx, setRoom } = this.audio;
    setRoom(BEHIND, seconds);
    if (!quiet) void this.step("step-out");
    this.load("outside").then((buffer) => {
      if (this.over) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LOOP_START;
      source.loopEnd = LOOP_START + Math.floor(buffer.duration - LOOP_START);
      source.connect(this.air);
      source.start(0, LOOP_START);
      this.playing.push(source);
      const t = ctx.currentTime;
      this.air.gain.setValueAtTime(0, t);
      this.air.gain.linearRampToValueAtTime(1, t + Math.max(1.5, seconds));
    }).catch(() => {});
  }

  /** A hand is on the glass, or no longer. */
  lean(on: boolean) {
    this.audio.setRoom(on ? CLOSER : BEHIND, on ? 1.2 : 2);
  }

  /** Back inside: the hub returns to its own size. */
  home(seconds: number, quiet: boolean) {
    const { ctx, setRoom } = this.audio;
    setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    if (!quiet) void this.step("step-in");
    const t = ctx.currentTime;
    this.air.gain.cancelScheduledValues(t);
    this.air.gain.setValueAtTime(this.air.gain.value, t);
    this.air.gain.linearRampToValueAtTime(0, t + seconds);
  }

  stop() {
    this.over = true;
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.playing.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}
