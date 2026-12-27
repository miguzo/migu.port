import { Player } from "../player";
import type { HubAudio } from "../types";
import { FieldSound } from "./field";

const VOLUME = 1;

/** One step out of the room, the field, and one step back in. Missing files are silent. */
export class SnowSound {
  private steps: Player;
  private field: FieldSound;

  constructor(private audio: HubAudio) {
    this.steps = new Player(audio, "/sounds/spaces/floor-snow/");
    this.field = new FieldSound(audio);
    this.steps.load("step-in").catch(() => {});
  }

  /** The visitor moves back, and is outside. `away` is 0 at the window. */
  out(seconds: number, away: number, quiet: boolean) {
    if (!quiet) void this.steps.once("step-out", { volume: VOLUME });
    this.field.enter(seconds, away);
  }

  /** One pull of the hand. */
  walk(away: number) {
    this.field.pull(away);
  }

  /** Back inside: the hub returns to its own size. */
  home(seconds: number, quiet: boolean) {
    this.audio.setRoom({ gain: 0.8, lowpass: 20000, highpass: 20 }, seconds);
    if (!quiet) void this.steps.once("step-in", { volume: VOLUME });
    this.field.leave(seconds);
  }

  stop() {
    this.steps.stop();
    this.field.stop();
  }
}
