import { glide, Player } from "../player";
import type { HubAudio } from "../types";

/** Loud enough to be missed when it stops, and no more. */
const TUBES = 0.3;
const MACHINES = 0.2;
const ROOM = 0.16;
const WINDOW = 0.11;
/** The same wind, with no glass in front of it. As loud as the field is. */
const OUTSIDE = 0.45;

/** What the room keeps of itself while the piece plays. */
const UNDER_TRACK = 0.4;

const STEPS = 17;
const STEP_S = 0.5;
const STARTER_S = 0.6;
const TICK_S = 0.5;
const TICKS = 6;

/** Seconds between two ticks of a cooling tube. After the last one, never again. */
const COOLING = [10, 12, 15, 20, 28, 41];

/** The starters, in seconds after the plate, and where they are in the room. */
const CLICKS = [
  { at: 0.36, pan: -0.55 },
  { at: 0.61, pan: 0.45 },
  { at: 1.17, pan: -0.1 },
  { at: 1.38, pan: 0.75 },
];
const HUM_BACK = 1.75;
const MACHINES_BACK = 2.6;

/** The echo file holds the echo louder by this much, to use its bits. */
const ECHO_FILE = 1.736;

/** An empty cafeteria, without the music: its lamps, its machines, the plate, one's own steps. */
export class RoomSound {
  private player: Player;
  private all: GainNode;
  private tubes: GainNode;
  private machines: GainNode;
  private window: GainNode;
  private motor: AudioParam | null = null;
  private echo: ConvolverNode;
  private act: GainNode;
  private air: GainNode;
  private on = true;
  private first = 0;
  private tick = 0;
  private watch = 0;

  /** `track` tells how loud the piece is at this moment, 0 to 1. */
  constructor(private audio: HubAudio, private track: () => number = () => 0) {
    const { ctx, out } = audio;
    this.player = new Player(audio, "/sounds/spaces/cafeteria/");
    this.all = this.gain(0, out);
    this.tubes = this.gain(TUBES, this.all);
    this.machines = this.gain(MACHINES, this.all);
    this.window = this.gain(0, this.all);
    this.air = this.gain(ROOM, this.all);

    this.echo = ctx.createConvolver();
    this.echo.normalize = false;
    this.echo.connect(this.gain(1 / ECHO_FILE, out));
    this.act = this.gain(1, out);

    this.player.loop("ballast", this.tubes);
    this.player.loop("fridge", this.machines, (source) => {
      this.motor = source.playbackRate;
      if (!this.on) this.motor.value = 0.35;
    });
    this.player.loop("room", this.air);
    this.player.loop("window", this.window);
    this.player.load("echo").then((buffer) => { this.echo.buffer = buffer; }).catch(() => {});
    ["plate", "machines-off", "starters", "ticks", "steps"].forEach((name) => {
      this.player.load(name).catch(() => {});
    });
  }

  private gain(value: number, into: AudioNode) {
    const node = this.audio.ctx.createGain();
    node.gain.value = value;
    node.connect(into);
    return node;
  }

  /** A place in the room: dry on one side, and what the walls give back. */
  private spot(pan: number, echo: number, into: AudioNode) {
    const { ctx } = this.audio;
    const at = ctx.createStereoPanner();
    at.pan.value = pan;
    at.connect(into);
    at.connect(this.gain(echo, this.echo));
    return at;
  }

  private under = () => {
    const track = Math.min(1, Math.max(0, this.track()));
    glide(this.all.gain, this.audio.ctx, 1 - (1 - UNDER_TRACK) * track, 0.8);
  };

  enter(seconds: number) {
    window.clearInterval(this.watch);
    glide(this.all.gain, this.audio.ctx, 1 - (1 - UNDER_TRACK) * this.track(), seconds / 3);
    this.watch = window.setInterval(this.under, 1000);
  }

  /**
   * One footfall on the way to the window, `n` from 1. Every walk starts at
   * another step of the seventeen, so that two walks are not alike either.
   * `near` is 0 far from the glass, 1 in front of it.
   */
  step(n: number, near: number) {
    if (n <= 1) this.first = (this.first + 1 + Math.floor(Math.random() * (STEPS - 1))) % STEPS;
    const close = Math.min(1, Math.max(0, near));
    void this.player.once("steps", {
      slot: (this.first + n - 1) % STEPS,
      length: STEP_S,
      volume: 0.62 * (1 - 0.55 * close),
      rate: 0.97 + Math.random() * 0.06,
      into: this.spot(n % 2 ? -0.07 : 0.07, 0.6 - 0.4 * close, this.audio.out),
    });
  }

  /**
   * The hand on the plate. Gives back the seconds at which the starters click,
   * for whoever wants the light to follow them. Quiet only sets the state.
   */
  lights(on: boolean, quiet = false): number[] {
    if (on === this.on) return [];
    this.on = on;
    const { ctx } = this.audio;

    // What the last touch had still to say is dropped.
    window.clearTimeout(this.tick);
    glide(this.act.gain, ctx, 0, 0.05);
    this.act = this.gain(1, this.audio.out);

    if (!quiet) void this.player.once("plate", { volume: 0.6, into: this.spot(0.05, 0.25, this.audio.out) });

    if (!on) {
      glide(this.tubes.gain, ctx, 0, 0.006, quiet ? 0 : 0.02);
      glide(this.machines.gain, ctx, 0, quiet ? 0.01 : 0.3);
      if (this.motor) glide(this.motor, ctx, 0.35, 0.45);
      // Run down, one second of the room alone, then the other side of the glass.
      glide(this.window.gain, ctx, WINDOW, 1.8, quiet ? 0 : 2.4);
      if (!quiet) {
        void this.player.once("machines-off", { volume: 0.5, into: this.spot(-0.4, 0.35, this.act) });
        this.cool(0);
      }
      return [];
    }

    glide(this.window.gain, ctx, 0, 0.25, quiet ? 0 : CLICKS[0].at);
    glide(this.tubes.gain, ctx, TUBES, 0.3, quiet ? 0 : HUM_BACK);
    glide(this.machines.gain, ctx, MACHINES, 0.5, quiet ? 0 : MACHINES_BACK);
    if (this.motor) glide(this.motor, ctx, 1, 0.4, quiet ? 0 : MACHINES_BACK);
    if (quiet) return [];
    return CLICKS.map(({ at, pan }, slot) => {
      const delay = at + (Math.random() - 0.5) * 0.08;
      void this.player.once("starters", {
        slot, length: STARTER_S, delay, volume: 0.35, into: this.spot(pan, 0.7, this.act),
      });
      return delay;
    });
  }

  /** A tube that loses its light for a moment: one small click, far up. */
  flicker() {
    if (!this.on) return;
    void this.player.once("starters", {
      slot: Math.floor(Math.random() * CLICKS.length), length: STARTER_S, volume: 0.09, into: this.spot(0.15, 0.7, this.all),
    });
  }

  private cool(n: number) {
    if (n >= COOLING.length) return;
    this.tick = window.setTimeout(() => {
      void this.player.once("ticks", {
        slot: (n * 5 + this.first) % TICKS,
        length: TICK_S,
        volume: 0.25,
        rate: 0.94 + Math.random() * 0.12,
        into: this.spot(Math.random() * 1.6 - 0.8, 0.8, this.act),
      });
      this.cool(n + 1);
    }, COOLING[n] * 1000 * (0.9 + Math.random() * 0.2));
  }

  /** Through the glass and into the wind. */
  outside(seconds: number) {
    window.clearTimeout(this.tick);
    glide(this.window.gain, this.audio.ctx, OUTSIDE, seconds / 3);
    glide(this.air.gain, this.audio.ctx, 0, seconds / 3);
  }

  leave(seconds: number) {
    this.quieten();
    glide(this.all.gain, this.audio.ctx, 0, seconds / 5);
    glide(this.act.gain, this.audio.ctx, 0, seconds / 5);
  }

  private quieten() {
    window.clearInterval(this.watch);
    window.clearTimeout(this.tick);
  }

  stop() {
    this.quieten();
    this.player.stop();
  }
}
