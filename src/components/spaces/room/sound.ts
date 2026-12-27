import { glide, Player } from "../player";
import type { HubAudio } from "../types";
import type { View } from "./renderer";

/** The hub, once it is a small box on the floor. */
const SMALL = { gain: 0.34, lowpass: 2400, highpass: 420 };
/** The same, behind one's back. */
const BEHIND = { gain: 0.16, lowpass: 1100, highpass: 300 };
/** Through the glass, from the snow. And further. */
const THROUGH = { gain: 0.09, lowpass: 520, highpass: 200 };
const NONE = { gain: 0, lowpass: 400, highpass: 200 };

/** The wind and how much of a wall there is before it, and what is left of the hub. */
const HEARD = {
  kneel: { wind: 0.22, wall: 320, room: SMALL },
  window: { wind: 0.55, wall: 900, room: BEHIND },
  field: { wind: 0.85, wall: 9000, room: NONE },
  yard: { wind: 0.8, wall: 9000, room: NONE },
  pane: { wind: 0.6, wall: 3600, room: THROUGH },
} as const;
const OUT: View[] = ["field", "yard", "pane"];
export const isOutside = (v: View) => OUT.includes(v);

export class RoomSound {
  private field: Player;
  private floor: Player;
  private wind: GainNode;
  private wall: BiquadFilterNode;

  constructor(private audio: HubAudio) {
    const { ctx, out } = audio;
    this.field = new Player(audio, "/sounds/spaces/floor-snow/");
    this.floor = new Player(audio, "/sounds/spaces/floor/");
    this.wind = ctx.createGain();
    this.wind.gain.value = 0;
    this.wall = ctx.createBiquadFilter();
    this.wall.type = "lowpass";
    this.wall.frequency.value = 320;
    this.wall.connect(this.wind).connect(out);
    this.field.loop("wind", this.wall);
    this.field.load("wood").catch(() => {});
    this.field.load("step-out").catch(() => {});
  }

  /** The visitor moves back, and the room becomes small. */
  back(seconds: number, quiet: boolean) {
    this.audio.setRoom(SMALL, seconds);
    if (!quiet) void this.floor.once("pullback", { volume: 0.7 });
    glide(this.wind.gain, this.audio.ctx, 0.22, seconds / 3);
  }

  /** Boards or snow under the feet, then the wind of the other place. Goes on through the cut. */
  walk(from: View, to: View) {
    const wood = (delay: number, rate: number) => void this.field.once("wood", { volume: 0.6, rate, delay });
    const snow = (delay: number, rate: number) => void this.field.once("step-out", { volume: 0.6, rate, delay });
    if (isOutside(from)) snow(0, 0.97);
    else wood(0, 0.96);
    if (isOutside(to)) snow(0.5, 1.04);
    else wood(0.5, 1.05);
    this.hear(to, 0.4, 1.2);
  }

  /** What one hears from there, without going. */
  hear(at: View, seconds: number, room = seconds) {
    const { ctx, setRoom } = this.audio;
    const it = HEARD[at];
    glide(this.wind.gain, ctx, it.wind, seconds);
    glide(this.wall.frequency, ctx, it.wall, seconds);
    setRoom(it.room, room);
  }

  /** Over the field to the building. */
  cross() {
    for (let i = 0; i < 4; i++) void this.field.once("step-out", { volume: 0.55 - i * 0.05, rate: 0.96 + (i % 2) * 0.07, delay: i * 0.42 });
  }

  home(seconds: number) {
    this.audio.setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    glide(this.wind.gain, this.audio.ctx, 0, seconds / 4);
  }

  stop() {
    this.field.stop();
    this.floor.stop();
  }
}
