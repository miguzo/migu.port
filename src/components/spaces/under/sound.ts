import type { HubAudio } from "../types";
import { clamp, CROSS, mix, smooth, type Mode } from "./motion";

const DIR = "/sounds/spaces/under/";
/**
 * The piece of music at the bottom. Streamed, never decoded into memory. The
 * file is not in the repository; dropping it there is all there is to do.
 */
const SONG = `${DIR}song.m4a`;
/** When it is over there is only water for a while, and then it starts again. */
const SONG_REST_MS = 9000;
/**
 * STAND-IN while song.m4a is missing: the lowest of the three chords, alone.
 * Delete this, `standIn()` and the chord files once the music is there.
 */
const STAND_IN = "chord-3";

/** Loops are cut to be seamless between these two points. */
const LOOP_START = 0.5;
const WATER_PERIOD = 42;
const CHORD_PERIOD = 24;
/** The body comes out of the water this long after surface.mp3 starts. */
export const SURFACE_LEAD_S = 0.62;

const EVERY_MS = 90;

export class UnderSound {
  private playing: AudioScheduledSourceNode[] = [];
  private water: GainNode;
  private dull: BiquadFilterNode;
  /** The music, far away or near. */
  private music: GainNode;
  private wall: BiquadFilterNode;
  private song: HTMLAudioElement | null = null;
  private songAt: MediaElementAudioSourceNode | null = null;
  private again: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private over = false;
  private last = 0;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    const chain = (lowpass: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = lowpass;
      filter.Q.value = 0.4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      filter.connect(gain);
      gain.connect(out);
      return { filter, gain };
    };
    ({ filter: this.dull, gain: this.water } = chain(6000));
    ({ filter: this.wall, gain: this.music } = chain(160));
    ["plunge", "surface"].forEach((n) => this.load(n).catch(() => {}));
    this.load("water").then((b) => this.loop(b, this.dull, WATER_PERIOD), () => {});

    const song = new Audio();
    this.song = song;
    song.preload = "auto";
    song.onerror = () => this.standIn();
    song.onended = () => {
      this.again = setTimeout(() => this.play(), SONG_REST_MS);
    };
    song.src = SONG;
    this.songAt = ctx.createMediaElementSource(song);
    this.songAt.connect(this.wall);
  }

  private standIn() {
    if (!this.song || this.over) return;
    this.song = null;
    this.load(STAND_IN).then((b) => this.loop(b, this.wall, CHORD_PERIOD), () => {});
  }

  private play() {
    if (this.over || !this.song) return;
    // Some phones refuse until a finger has lifted. nudge() asks again then.
    this.song.play().catch(() => {});
  }

  /** From inside a gesture: whatever was refused before is allowed now. */
  nudge() {
    if (this.started && this.song?.paused && !this.song.ended) this.play();
  }

  private load(name: string) {
    return this.audio.load(`${DIR}${name}.mp3`);
  }

  private loop(buffer: AudioBuffer, to: AudioNode, period: number) {
    if (this.over) return;
    const source = this.audio.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_START;
    source.loopEnd = LOOP_START + period;
    source.connect(to);
    source.start(0, LOOP_START);
    this.playing.push(source);
  }

  private async once(name: string, gain: number, lowpass = 0, rate = 1) {
    const { ctx, out } = this.audio;
    // Before the first gesture they would all wait and then play at once.
    if (ctx.state !== "running") return;
    try {
      const asked = ctx.currentTime;
      const buffer = await this.load(name);
      if (this.over || ctx.currentTime - asked > 0.25) return;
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
      source.start();
      this.playing.push(source);
    } catch { /* silence is fine */ }
  }

  plunge() { void this.once("plunge", 0.8); }
  surface() { void this.once("surface", 0.75); }
  /** The back touches the bottom. The hand can let go. */
  settle() { void this.once("plunge", 0.55, 130, 0.55); }
  /** The body moves again. Heard at once, before there is anything to see. */
  leave() { void this.once("plunge", 0.6, 420, 0.7); }

  /** Everything follows the depth. `rested`: 0 to 1, how long at the bottom. */
  follow(d: number, breath: number, mode: Mode, rested: number, now: number) {
    if (this.over || now - this.last < EVERY_MS) return;
    this.last = now;
    const { ctx, setRoom } = this.audio;
    const t = ctx.currentTime;
    const to = (p: AudioParam, v: number, tau: number) => p.setTargetAtTime(v, t, tau);
    const up = mode === "rise" || mode === "dip";
    const under = smooth(CROSS * 0.35, CROSS * 1.1, d);

    // The water never stops, not even in the black. It steps back a little
    // for the music, and breathes with the body.
    const deep = mix(0.95 - 0.3 * d, 0.34, rested);
    to(this.water.gain, under * deep * (1 + 0.18 * breath) * (mode === "rise" ? 1.25 : 1), up ? 0.09 : 0.14);
    to(this.dull.frequency, 6000 * (520 / 6000) ** smooth(0.05, 1, d), 0.25);

    // The music: a wall first, then a room, then here. Going up it stays
    // behind, and takes its time to go.
    const near = smooth(0.44, 1, d);
    if (near > 0 && !this.started) {
      this.started = true;
      this.play();
    }
    const level = this.song ? 0.9 : 1.6;
    to(this.music.gain, level * near ** 1.4, up ? 1.3 : 0.35);
    to(this.wall.frequency, 160 * (18000 / 160) ** (near ** 2), up ? 0.7 : 0.4);

    // The room above: open, then behind the water, then gone with the light.
    const low = d < CROSS ? 20000 * (700 / 20000) ** under : 700 * (140 / 700) ** smooth(CROSS, 0.7, d);
    setRoom({ gain: 0.8 * (1 - 0.35 * under) * (1 - smooth(CROSS, 0.86, d)), lowpass: low }, 0.22);
  }

  stop() {
    this.over = true;
    clearTimeout(this.again);
    // The hub is fading `out` at this very moment. Let it, then stop.
    const until = this.audio.ctx.currentTime + 0.7;
    this.playing.forEach((s) => { try { s.stop(until); } catch { /* already over */ } });
    const { song, songAt } = this;
    this.song = null;
    setTimeout(() => {
      songAt?.disconnect();
      if (!song) return;
      song.onerror = song.onended = null;
      song.pause();
      song.removeAttribute("src");
      song.load();
    }, 700);
  }
}

/** Seconds until the eyes come out, going up at this speed. */
export const untilSurface = (d: number, v: number) =>
  v < 0 ? clamp((d - CROSS * 0.6) / -v, 0, 99) : 99;
