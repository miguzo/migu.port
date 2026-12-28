/**
 * Two old tubes, one over the tables and one by the painting. Now and then one
 * of them loses its light for a moment and gets it back. Never both, and never
 * the rest of the room.
 */
export type Lamp = readonly [number, number];
/** Where they hang: x, z. The first is the one where a tube was changed once. */
export const TIRED: readonly Lamp[] = [[1.2, 8.7], [-1.8, 12.3]];

/** Seconds of peace between two times. */
const PEACE = [7, 22] as const;
/** The first time comes a little sooner, so that a short visit has it too. */
const FIRST = [4, 9] as const;

const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

export class Tired {
  which = 0;
  /** How much of its light is gone, 0 to 1. */
  gone = 0;
  private to = 0;
  private left = 0;
  private next = between(FIRST);

  /** `tick` is called when it starts to go, for the ear. */
  constructor(private tick: () => void) {}

  update(dt: number, on: boolean) {
    if (!on) {
      this.gone = this.to = this.left = 0;
      this.next = between(FIRST);
      return;
    }
    this.next -= dt;
    if (this.next <= 0) {
      if (!this.left) {
        this.which = Math.floor(Math.random() * TIRED.length);
        this.left = 2 + Math.floor(Math.random() * 4);
        this.tick();
      }
      // Down and up, never twice the same, and slower than the eye minds.
      const down = !this.to;
      this.to = down ? 0.35 + Math.random() * 0.65 : 0;
      if (!down) this.left--;
      this.next = !down && !this.left ? between(PEACE) : 0.09 + Math.random() ** 3 * (down ? 0.5 : 0.35);
    }
    // It goes at once. The powder in the tube glows for a moment, and it comes back in steps of its own.
    this.gone = this.to + (this.gone - this.to) * Math.exp(-dt / (this.to > this.gone ? 0.018 : 0.035));
  }
}
