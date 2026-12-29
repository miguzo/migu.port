import { GLASS_BOX, leaveOnGlass, leftOnGlass } from "./traces";

/** A cell is three picture pixels wide. */
const CELL = 3;
const [LEFT, TOP, RIGHT, BOTTOM] = GLASS_BOX;
export const MIST_W = Math.ceil((RIGHT - LEFT) / CELL);
export const MIST_H = Math.ceil((BOTTOM - TOP) / CELL);

/** A wiped place stays open this long, then closes in that time. Seconds. */
const STAYS = 5;
const CLOSES = 9;

/**
 * The mist on her window in the hub. It is in the picture itself, so she is
 * never seen before somebody has wiped it. One wipes it from close by, after a
 * click, never from here (spaces/Glass.tsx). Here is only what is left open.
 */
export class Mist {
  /** 255 misted, 0 open. One byte for each cell. */
  readonly bytes = new Uint8Array(MIST_W * MIST_H).fill(255);
  /** Something is open, so there is something to paint. */
  open = false;
  /** `bytes` is not what it was. */
  changed = true;
  /** 1 misted, 0 open, and below that: open for a while longer. */
  private cells = new Float32Array(MIST_W * MIST_H).fill(1);

  /** What was wiped from close by is open here too, once. */
  takeBack() {
    const canvas = leftOnGlass();
    if (!canvas) return;
    leaveOnGlass(null);
    const small = document.createElement("canvas");
    small.width = MIST_W;
    small.height = MIST_H;
    const ctx = small.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(canvas, 0, 0, MIST_W, MIST_H);
    const { data } = ctx.getImageData(0, 0, MIST_W, MIST_H);
    for (let i = 0; i < this.cells.length; i++) {
      const v = data[i * 4] / 255;
      this.cells[i] = v < 0.5 ? (v - 0.5) * 2 * (STAYS / CLOSES) : (v - 0.5) * 2;
    }
    this.open = this.changed = true;
  }

  /** It closes by itself. `fast`: a breath takes all of it at once. */
  step(dt: number, fast: boolean) {
    if (!this.open && !this.changed) return;
    const more = fast ? dt * 6 : dt / CLOSES;
    let open = false;
    for (let i = 0; i < this.cells.length; i++) {
      const v = Math.min(1, (fast ? Math.max(0, this.cells[i]) : this.cells[i]) + more);
      this.cells[i] = v;
      this.bytes[i] = v <= 0 ? 0 : v * 255;
      if (v < 1) open = true;
    }
    this.open = open;
    this.changed = true;
  }
}
