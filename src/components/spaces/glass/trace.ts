import { GLASS_BOX } from "@/components/hub/traces";
import type { Water } from "./drops";
import { OPENING, toUnit, type Layout } from "./surface";

const W = 162;
const H = 236;

/**
 * What the hub keeps of a visit: a small picture of where the glass is clear.
 * Only the cleared shape, never the strokes or a word, in memory only.
 */
export function shape(water: Water, pane: Layout["pane"]): HTMLCanvasElement | null {
  if (!water.touched) return null;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(W, H);
  const m = toUnit(OPENING);
  const [left, top, right, bottom] = GLASS_BOX;
  for (let i = 0; i < W * H; i++) {
    const X = left + (((i % W) + 0.5) / W) * (right - left);
    const Y = top + ((Math.floor(i / W) + 0.5) / H) * (bottom - top);
    const z = m[6] * X + m[7] * Y + m[8];
    const u = (m[0] * X + m[1] * Y + m[2]) / z;
    const v = (m[3] * X + m[4] * Y + m[5]) / z;
    image.data[i * 4] = 255 * (1 - water.wiped(u * pane.w, v * pane.h, 5));
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
