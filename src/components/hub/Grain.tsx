"use client";
import { useEffect, useRef } from "react";
import { onFoot } from "./version";

/** One grain for the hub and everything that opens from it: the same film. */
const TILE = 384;
/** 1 is a full overlay of the noise. */
const STRENGTH = 0.11;
/** Pictures in a second. */
const RATE = 14;
/** Above the spaces, under the gate. */
const Z = 9000;

/** Clumps rather than dots: a soft size under a fine one. It repeats without a seam. */
function tile() {
  const c = document.createElement("canvas");
  c.width = c.height = TILE;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(TILE, TILE);
  const raw = Float32Array.from({ length: TILE * TILE }, () => Math.random() - 0.5);
  const at = (x: number, y: number) => raw[((y + TILE) % TILE) * TILE + ((x + TILE) % TILE)];
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const near = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1);
      const round = at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1);
      const v = 128 + (at(x, y) * 0.8 + near * 0.42 + round * 0.24) * 150;
      const i = (y * TILE + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function Grain() {
  const it = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = it.current!;
    if (!onFoot()) return;
    el.style.backgroundImage = `url(${tile()})`;
    el.style.display = "block";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const at = () => -Math.floor(Math.random() * TILE);
      el.style.transform = `translate(${at()}px, ${at()}px)`;
    }, 1000 / RATE);
    return () => clearInterval(timer);
  }, []);
  return (
    <div
      ref={it}
      aria-hidden
      style={{
        display: "none", position: "fixed", left: 0, top: 0, width: `calc(100vw + ${TILE}px)`, height: `calc(100vh + ${TILE}px)`,
        zIndex: Z, pointerEvents: "none", mixBlendMode: "overlay", opacity: STRENGTH, willChange: "transform",
      }}
    />
  );
}
