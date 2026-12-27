import { ABOVE, HOLE, HUB_RATIO, type View } from "./view";
import { mix, smooth } from "./motion";

/** The same descent out of two images, for a browser without WebGL. */
export function drawFlat(el: HTMLElement, v: View, dark: number, open: number, vh: number) {
  const [top, through] = Array.from(el.querySelectorAll("img"));
  const below = el.querySelector<HTMLElement>("[data-below]")!;
  const hole = el.querySelector<HTMLElement>("[data-hole]")!;
  top.style.width = "100px";
  top.style.transform = `translate(${v.picture.x}px, ${v.picture.y}px) scale(${v.picture.w / 100})`;
  // No line of water here: one side dissolves into the other.
  below.style.opacity = String(1 - smooth(0.1, 0.9, v.line / vh));
  const { x, y, k } = v.hole;
  hole.style.clipPath = `polygon(${HOLE.map(([a, b]) => `${(x + a * k).toFixed(1)}px ${(y + b * k).toFixed(1)}px`).join(",")})`;
  hole.style.filter = `brightness(${mix(0.6, 0.12, smooth(0, 0.95, dark)).toFixed(3)}) sepia(0.25)`;
  hole.style.opacity = String(open);
  through.style.width = "100px";
  through.style.transform =
    `translate(${v.room.x - ABOVE.u * v.room.w}px, ${v.room.y - ABOVE.v * HUB_RATIO * v.room.w}px) scale(${v.room.w / 100})`;
}
