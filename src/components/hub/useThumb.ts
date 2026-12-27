import { useCallback, useEffect, useRef, type RefObject } from "react";

/** Less than this is a touch that trembled. */
const SLOP_PX = 9;
/** Let go while moving, the room slides on for about this long. */
const GLIDE_MS = 170;
const SETTLE = "transform 0.55s cubic-bezier(0.15, 0.7, 0.25, 1)";

/**
 * On a phone held upright the room is wider than the window, and a thumb moves
 * it sideways. `moved` tells whether this touch did, and is then no touch on
 * anything. The strip on the wall is pulled itself and does not take part.
 */
export function useThumb(frame: RefObject<HTMLDivElement | null>, onSlide: () => void) {
  const moved = useRef(false);
  const slide = useRef(onSlide);
  useEffect(() => { slide.current = onSlide; });

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let hand: null | { id: number; x: number; y: number; from: number; trail: [number, number][] } = null;
    /** How far the room can go either way. 0: all of it is in the window. */
    const reach = () => Math.max(0, (el.offsetWidth - window.innerWidth) / 2);
    const now = () => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;
    const put = (x: number, transition: string) => {
      const end = reach();
      el.style.transition = transition;
      el.style.setProperty("--pan", `${Math.min(end, Math.max(-end, x)).toFixed(1)}px`);
    };
    const onDown = (e: PointerEvent) => {
      moved.current = false;
      if (e.pointerType !== "touch" || !e.isPrimary || !reach()) return;
      if (!(e.target instanceof Element) || !el.contains(e.target)) return;
      if (e.target.closest('[data-opening="cafeteria"]')) return;
      hand = { id: e.pointerId, x: e.clientX, y: e.clientY, from: now(), trail: [[e.timeStamp, e.clientX]] };
    };
    const onMove = (e: PointerEvent) => {
      if (!hand || e.pointerId !== hand.id) return;
      const dx = e.clientX - hand.x;
      if (!moved.current) {
        if (Math.abs(dx) < SLOP_PX || Math.abs(dx) < Math.abs(e.clientY - hand.y)) return;
        moved.current = true;
        slide.current();
      }
      hand.trail.push([e.timeStamp, e.clientX]);
      while (hand.trail.length > 2 && e.timeStamp - hand.trail[0][0] > 90) hand.trail.shift();
      put(hand.from + dx, "none");
    };
    const onUp = (e: PointerEvent) => {
      if (!hand || e.pointerId !== hand.id) return;
      const { trail, from, x } = hand;
      hand = null;
      if (!moved.current) return;
      const [t, at] = trail[0];
      const speed = (e.clientX - at) / Math.max(16, e.timeStamp - t);
      put(from + e.clientX - x + speed * GLIDE_MS, SETTLE);
    };
    const onClick = (e: MouseEvent) => {
      if (!moved.current) return;
      moved.current = false;
      e.preventDefault();
      e.stopPropagation();
    };
    /** The phone was turned: from the start again. */
    const onResize = () => {
      el.style.transition = "none";
      el.style.removeProperty("--pan");
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("orientationchange", onResize);
    };
  }, [frame]);

  return useCallback(() => moved.current, []);
}
