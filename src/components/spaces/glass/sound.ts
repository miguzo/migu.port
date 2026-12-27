import type { HubAudio } from "../types";

const DIR = "/sounds/spaces/glass/";
/** Loops are cut to be seamless between these two points. */
const LOOP_START = 0.5;
const CLOSE_PERIOD = 30;
const FINGER_PERIOD = 3;

/** The room, once your face is against the glass. */
const AWAY = { gain: 0.2, lowpass: 620, highpass: 60 };
/** What comes from her side goes through the pane first. */
const THROUGH = 850;
/** Every sound rises over this long at least. Nothing here is sudden. */
const SOFT_S = 0.07;

type Finger = { gain: GainNode; source: AudioBufferSourceNode };

export class GlassSound {
  private playing: AudioScheduledSourceNode[] = [];
  private close: GainNode;
  private pane: BiquadFilterNode;
  private fingers: { mine?: Finger; hers?: Finger } = {};
  private breath: GainNode | null = null;
  /** False once the finger has left, even if the sound was still loading. */
  private breathing = false;
  private over = false;
  private turn = { out: 0, end: 0 };
  private lastDrop = -Infinity;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    this.close = ctx.createGain();
    this.close.gain.value = 0;
    this.close.connect(out);
    this.pane = ctx.createBiquadFilter();
    this.pane.type = "lowpass";
    this.pane.frequency.value = THROUGH;
    this.pane.connect(out);
    ["breath-out-1", "breath-out-2", "breath-in", "finger-end-1", "finger-end-2", "drop"]
      .forEach((n) => this.load(n).catch(() => {}));
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  /** One sound, once. Silent until the browser has allowed sound at all. */
  private async play(name: string, gain: number, { hers = false, rate = 1, pan = 0 } = {}) {
    const { ctx, out } = this.audio;
    if (ctx.state !== "running") return null;
    try {
      const buffer = await this.load(name);
      if (this.over || ctx.state !== "running") return null;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + SOFT_S);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      source.connect(g).connect(p).connect(hers ? this.pane : out);
      source.start();
      this.playing.push(source);
      source.onended = () => { this.playing = this.playing.filter((s) => s !== source); };
      return g;
    } catch {
      return null;
    }
  }

  private async loop(name: string, period: number, into: AudioNode) {
    const buffer = await this.load(name);
    if (this.over) return null;
    const source = this.audio.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_START;
    source.loopEnd = LOOP_START + period;
    source.connect(into);
    source.start(0, LOOP_START);
    this.playing.push(source);
    return source;
  }

  arrive(seconds: number) {
    const { ctx, out, setRoom } = this.audio;
    setRoom(AWAY, seconds);
    this.loop("close", CLOSE_PERIOD, this.close).then((source) => {
      if (!source) return;
      const t = ctx.currentTime;
      this.close.gain.setValueAtTime(0, t);
      this.close.gain.linearRampToValueAtTime(0.9, t + Math.max(1.6, seconds));
    }).catch(() => {});
    for (const who of ["mine", "hers"] as const) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(who === "mine" ? out : this.pane);
      this.loop("finger-loop", FINGER_PERIOD, gain)
        .then((source) => { if (source) this.fingers[who] = { gain, source }; })
        .catch(() => {});
    }
  }

  /** `speed` in CSS pixels a second. 0 is silence. Call it every frame. */
  finger(who: "mine" | "hers", speed: number) {
    const f = this.fingers[who];
    if (!f) return;
    const k = Math.min(1, speed / 1500);
    const loud = speed < 6 ? 0 : (0.14 + 0.72 * Math.sqrt(k)) * (who === "mine" ? 1 : 0.55);
    const t = this.audio.ctx.currentTime;
    f.gain.gain.setTargetAtTime(loud, t, loud ? 0.05 : 0.07);
    f.source.playbackRate.setTargetAtTime(0.78 + 0.5 * k, t, 0.08);
  }

  lift(pan: number) {
    void this.play(`finger-end-${1 + (this.turn.end++ % 2)}`, 0.5, { pan });
  }

  /** The visitor breathes out. */
  breathe() {
    this.breathing = true;
    void this.play(`breath-out-${1 + (this.turn.out++ % 2)}`, 0.8, { rate: 0.94 + Math.random() * 0.1 })
      .then((g) => {
        this.breath = g;
        if (!this.breathing) this.hush();
      });
  }

  /** She breathes out, on the other side. */
  exhale() {
    void this.play(`breath-out-${1 + (this.turn.out++ % 2)}`, 0.6, { hers: true, rate: 0.9 });
  }

  /** The finger left before the breath was over. */
  hush() {
    this.breathing = false;
    const t = this.audio.ctx.currentTime;
    this.breath?.gain.setTargetAtTime(0, t + SOFT_S, 0.12);
    this.breath = null;
  }

  inhale() {
    void this.play("breath-in", 0.7, { hers: true });
  }

  drop(pan: number) {
    const now = this.audio.ctx.currentTime;
    if (now - this.lastDrop < 4) return;
    this.lastDrop = now;
    void this.play("drop", 0.4, { pan });
  }

  /** Back into the room. */
  home(seconds: number) {
    const { ctx, setRoom } = this.audio;
    setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    this.hush();
    this.finger("mine", 0);
    this.finger("hers", 0);
    this.close.gain.cancelScheduledValues(ctx.currentTime);
    this.close.gain.setTargetAtTime(0, ctx.currentTime, seconds / 3);
  }

  stop() {
    this.over = true;
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.playing.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}
