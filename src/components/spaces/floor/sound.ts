import type { HubAudio } from "../types";

const DIR = "/sounds/spaces/floor/";
/** Loops are cut to be seamless between these two points. */
const LOOP_START = 0.5;
const NIGHT_PERIOD = 51;

/** The next room is heard this long after arriving, then now and then. */
const FIRST_VISIT_S = 5;
const EVERY_S = [80, 130] as const;
/**
 * In nextdoor.mp3 somebody comes in, makes tea, and goes out again. These are
 * the seconds at which the steps cross the light under the door.
 */
const PASSES = [1.35, 19.6];

/** How the hub sounds once it is a box on the floor. */
const SMALL = { gain: 0.34, lowpass: 2400, highpass: 420 };

export class FloorSound {
  private beds: AudioScheduledSourceNode[] = [];
  private night: GainNode;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private over = false;
  private turn = 0;
  /** Context time at which nextdoor.mp3 last started. */
  private visitor = -Infinity;

  constructor(private audio: HubAudio) {
    this.night = audio.ctx.createGain();
    this.night.gain.value = 0;
    this.night.connect(audio.out);
    // Asked for early, so that the first pull of the cord is not late.
    ["cord-on", "cord-off", "swing", "swing-2"].forEach((n) => this.load(n).catch(() => {}));
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private async play(name: string, gain: number, { offset = 0, pan = 0 } = {}) {
    const { ctx, out } = this.audio;
    try {
      const buffer = await this.load(name);
      if (this.over) return null;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = gain;
      let tail: AudioNode = source.connect(g);
      if (pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        tail = tail.connect(p);
      }
      tail.connect(out);
      source.start(0, offset);
      this.beds.push(source);
      return source;
    } catch {
      return null;
    }
  }

  /** The visitor moves back and the room becomes small. */
  back(seconds: number, quiet: boolean) {
    const { ctx, setRoom } = this.audio;
    setRoom(SMALL, seconds);
    if (!quiet) void this.play("pullback", 0.8);
    this.load("night").then((buffer) => {
      if (this.over) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LOOP_START;
      source.loopEnd = LOOP_START + NIGHT_PERIOD;
      source.connect(this.night);
      source.start(0, LOOP_START);
      this.beds.push(source);
      const t = ctx.currentTime;
      this.night.gain.setValueAtTime(0, t);
      this.night.gain.linearRampToValueAtTime(1.3, t + Math.max(1.5, seconds));
    }).catch(() => {});
    this.expect(seconds + FIRST_VISIT_S);
  }

  private expect(seconds: number) {
    this.timer = setTimeout(async () => {
      const source = await this.play("nextdoor", 1);
      if (source) this.visitor = this.audio.ctx.currentTime;
      if (!this.over) this.expect(EVERY_S[0] + Math.random() * (EVERY_S[1] - EVERY_S[0]));
    }, seconds * 1000);
  }

  /** 1, less while somebody stands between the hall lamp and the door. */
  doorLight() {
    const at = this.audio.ctx.currentTime - this.visitor;
    let light = 1;
    for (const pass of PASSES) light -= 0.85 * Math.exp(-(((at - pass) / 0.34) ** 2));
    return Math.max(0, light);
  }

  /** The files hold 0.17 s of tension before the click. The hand did that. */
  click(on: boolean) {
    void this.play(on ? "cord-on" : "cord-off", 1.1, { offset: 0.12 });
  }

  /** At the end of a swing. `where` runs from -1 to 1. */
  creak(where: number) {
    void this.play(this.turn++ % 2 ? "swing-2" : "swing", Math.min(1, Math.abs(where) * 1.3), { pan: where * 0.7 });
  }

  /** Back inside: the hub returns to its own size. */
  home(seconds: number) {
    const { ctx, setRoom } = this.audio;
    clearTimeout(this.timer);
    setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    const t = ctx.currentTime;
    this.night.gain.cancelScheduledValues(t);
    this.night.gain.setValueAtTime(this.night.gain.value, t);
    this.night.gain.linearRampToValueAtTime(0, t + seconds);
  }

  stop() {
    this.over = true;
    clearTimeout(this.timer);
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.beds.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
  }
}
