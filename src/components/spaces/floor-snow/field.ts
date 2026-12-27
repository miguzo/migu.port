import { glide, Player } from "../player";
import type { HubAudio } from "../types";

/** The hub's own sound, through the wall and the closed window, at the pane. */
const BEHIND = { gain: 0.12, lowpass: 380, highpass: 110 };

const WIND = 0.5;
const PULLS = 6;
const PULL_S = 2.4;

/** The field between the last house and the lit window. `away` is 1 at thirty metres, 0 at the pane. */
export class FieldSound {
  private player: Player;
  private wind: GainNode;
  private open: BiquadFilterNode;
  private next = Math.floor(Math.random() * PULLS);

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    this.player = new Player(audio, "/sounds/spaces/floor-snow/");
    this.wind = ctx.createGain();
    this.wind.gain.value = 0;
    this.open = ctx.createBiquadFilter();
    this.open.type = "lowpass";
    this.open.frequency.value = 400;
    this.open.connect(this.wind).connect(out);
    this.player.loop("wind", this.open);
    this.player.load("pulls").catch(() => {});
  }

  /** Nearer the house there is less wind, and at the very end the room behind the wall. */
  place(away: number, seconds: number) {
    const { ctx, setRoom } = this.audio;
    const far = Math.min(1, Math.max(0, away));
    const near = 1 - far;
    glide(this.wind.gain, ctx, WIND * (0.1 + 0.9 * far ** 1.5), seconds / 3);
    glide(this.open.frequency, ctx, 350 + 1250 * far, seconds / 3);
    setRoom({
      gain: BEHIND.gain * near ** 2.5,
      lowpass: BEHIND.lowpass * (0.6 + 0.4 * near),
      highpass: BEHIND.highpass,
    }, seconds);
  }

  enter(seconds: number, away: number) {
    this.place(away, seconds);
  }

  /** One pull of the hand: two or three steps, then the place one has come to. */
  pull(away: number) {
    void this.player.once("pulls", {
      slot: this.next, length: PULL_S, volume: 0.8, rate: 0.96 + Math.random() * 0.07,
    });
    this.next = (this.next + 1) % PULLS;
    this.place(away, 1.8);
  }

  /** The hub's own sound is given back by whoever brings the visitor home. */
  leave(seconds: number) {
    glide(this.wind.gain, this.audio.ctx, 0, seconds / 4);
  }

  stop() {
    this.player.stop();
  }
}
