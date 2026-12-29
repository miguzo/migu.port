"use client";
import { useEffect, useRef } from "react";

/** How long nobody is in the snow, and how slowly somebody is. */
const ALONE_S = 7;
const COMES_S = 14;

/**
 * What the television shows when no channel is on: the window of Melody, the
 * one the small set in the hub already shows. It snows, and if one waits,
 * somebody stands outside. The glass is the way in.
 */
export function TvWindow({ onEnter }: { onEnter: () => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const W = (el.width = 480);
    const H = (el.height = 316);
    const flakes = Array.from({ length: 110 }, () => {
      const near = Math.random() ** 2;
      return { x: Math.random() * W, y: Math.random() * H, r: 0.5 + near * 1.5, v: 9 + near * 26, p: Math.random() * 6.3 };
    });
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "rgba(238,240,236,.75)";
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(now / 1700 + f.p) * 5 * dt - 3 * dt;
        if (f.y > H + 3) { f.y = -3; f.x = Math.random() * W; }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.3);
        ctx.fill();
      }
      if (!calm) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <button type="button" className="tv-window" aria-label="Go through the glass" onClick={onEnter}>
      <span className="tv-window-picture">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/melody/tv-window.webp" alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/melody/tv-ghost.webp" alt="" style={{ animation: `tv-she ${COMES_S * 3}s ease-in-out ${ALONE_S}s infinite both` }} />
        <canvas ref={canvas} aria-hidden />
      </span>
    </button>
  );
}
