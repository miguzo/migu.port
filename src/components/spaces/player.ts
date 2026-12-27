import type { HubAudio } from "./types";

/** Loops are cut to be seamless from here, over a whole number of seconds. */
const LOOP_START = 0.5;
/** In a file of several short sounds, the silence before each one. */
const LEAD = 0.03;

type Shot = {
  volume: number;
  /** Where it goes. The space's own output when left out. */
  into?: AudioNode;
  /** Seconds from now. */
  delay?: number;
  rate?: number;
  /** One part of a file that holds several, all of the same length. */
  slot?: number;
  length?: number;
};

/** Plays the files of one space. A missing file is silent, and nothing else changes. */
export class Player {
  private playing = new Set<AudioScheduledSourceNode>();
  private over = false;

  constructor(private audio: HubAudio, private dir: string) {}

  load(name: string) {
    return this.audio.load(`${this.dir}${name}.mp3`);
  }

  /** Runs without end into `into`. `ready` gets the source, to change its speed. */
  loop(name: string, into: AudioNode, ready?: (source: AudioBufferSourceNode) => void) {
    this.load(name).then((buffer) => {
      if (this.over) return;
      const source = this.audio.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LOOP_START;
      source.loopEnd = LOOP_START + Math.floor(buffer.duration - LOOP_START);
      source.connect(into);
      source.start(0, LOOP_START);
      this.keep(source);
      ready?.(source);
    }).catch(() => {});
  }

  async once(name: string, { volume, into, delay = 0, rate = 1, slot = 0, length }: Shot) {
    const { ctx, out } = this.audio;
    if (ctx.state !== "running") return;
    try {
      const when = ctx.currentTime + delay;
      const buffer = await this.load(name);
      // Too late, it would belong to nothing.
      if (this.over || ctx.currentTime - when > 0.35) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      gain.gain.value = volume;
      source.connect(gain).connect(into ?? out);
      const at = Math.max(when, ctx.currentTime);
      if (length) source.start(at, slot * length + LEAD, length - LEAD);
      else source.start(at);
      this.keep(source, gain);
    } catch { /* silence is fine */ }
  }

  private keep(source: AudioScheduledSourceNode, gain?: GainNode) {
    this.playing.add(source);
    source.onended = () => {
      this.playing.delete(source);
      source.disconnect();
      gain?.disconnect();
    };
  }

  /** The hub is fading `out` at this very moment. Let it, then stop. */
  stop() {
    this.over = true;
    const until = this.audio.ctx.currentTime + 0.7;
    this.playing.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}

/** From wherever it is now, without a click. About three times `tau` to get there. */
export function glide(param: AudioParam, ctx: BaseAudioContext, to: number, tau: number, delay = 0) {
  param.cancelScheduledValues(ctx.currentTime);
  param.setTargetAtTime(to, ctx.currentTime + delay, Math.max(0.005, tau));
}
