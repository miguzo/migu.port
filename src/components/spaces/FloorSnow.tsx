"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import type { SpaceProps } from "./types";
import { ART, EMPTY, HUB_RATIO, loadFrame, onPane, seat, type Frame } from "./floor-snow/frame";
import { SnowRenderer, type Look, type Slot } from "./floor-snow/renderer";
import { SnowSound } from "./floor-snow/sound";
import styles from "./floor-snow/snow.module.css";

/** Moving back from the picture, and going back into it. */
const OUT_MS = 2900;
const IN_MS = 1900;
const FADE_MS = 500;
/** The canvas takes over from the page's own picture, which looks the same. */
const TAKEOVER_MS = 180;
/** Without its pictures there is no outside. Give the visitor the hub back. */
const LOAD_LIMIT_MS = 15000;
/** She leaves the television, and is there again, while everything moves. */
const EMPTY_FROM = 0.3;
const EMPTY_AT = 0.8;

/** Shorter than this and without moving, a press on the pane is a knock. */
const TAP_MS = 300;
const TAP_PX = 10;
/** A hand is about 0.12 hub wide on the glass. A finger has to see past itself. */
const HAND = 0.1;
const HAND_PX = { mouse: 24, touch: 38 };
/** Seconds for the light to go from under the hand, and to come back. */
const CLEAR_S = 0.7;
const COVER_S = 2;
/** Breath gathers slowly, and stays longer. */
const FOG_S = 1.6;
const FOG_GONE_S = 7;

/** Where one can stand. Moving is always from wherever one is to one of them. */
type Station = "hub" | "outside";
const FAR: Record<Station, number> = { hub: 0, outside: 1 };
const MOVE_MS: Record<Station, number> = { hub: IN_MS, outside: OUT_MS };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Slow to leave, slow to arrive. */
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

const picture = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

/** Opened from the hub, the address would name the other version. */
function sayWhich() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("in") || url.searchParams.get("v") === "snow") return;
  url.searchParams.set("v", "snow");
  window.history.replaceState(null, "", url);
}

export default function FloorSnow(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  /** Set once if there is no WebGL: plain images stand in for the canvas. */
  const [plain, setPlain] = useState<{ hub: string; size: string; frame: Frame } | null>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  useEffect(() => { leave.current = onLeave; pictureNow.current = props.picture; });

  /** Filled by the effect below, for `leaving`. */
  const go = useRef<{ back: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.back();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const boxEl = box.current!;
    const size = Math.min(window.innerWidth, window.innerHeight) < 700 ? "-small" : "";
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";
    sayWhich();

    let gone = false;
    let raf = 0;
    let gl: SnowRenderer | null = null;
    const sound = new SnowSound(audio);
    const done = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      leave.current();
    };

    // ---------- STATE ----------
    let phase: "load" | "moving" | "here" = "load";
    let to: Station = "outside";
    let since = performance.now();
    /** 0 at the picture, 1 outside. */
    let far = 0;
    let farFrom = 0;
    let frame: Frame | null = null;
    /** Looking around: where the eye is, and where it is going. */
    const eye = { x: 0, y: 0, tx: 0, ty: 0 };
    const mouse = { x: 0, y: 0, seen: false };
    let drag: null | { id: number; x: number; y: number; tx: number; ty: number } = null;
    /** Pressed on the pane: in the window, and since when. */
    let hold: null | { id: number; x: number; y: number; x0: number; y0: number; at: number; moved: boolean } = null;
    /** Where the hand is or was, on the glass itself. */
    const hand = { x: 0, y: 0, r: HAND };
    let clear = 0;
    let fog = 0;
    let look: Look | null = null;
    let drawn = "";

    // ---------- PICTURES ----------
    const abort = new AbortController();
    const limit = setTimeout(() => { if (phase === "load") done(); }, LOAD_LIMIT_MS);
    try {
      gl = new SnowRenderer(cv);
    } catch { /* plain images, once the frame is known */ }
    const put = (slot: Slot, src: string) =>
      picture(src).then((img) => {
        if (gone) return;
        gl?.put(slot, img);
        drawn = "";
      });

    Promise.all([
      loadFrame(abort.signal),
      put("hub", hubSrc),
      put("snow", `${ART}snow${size}.webp`),
    ]).then(([it]) => {
      if (gone || phase !== "load") return;
      frame = it;
      if (!gl) setPlain({ hub: hubSrc, size, frame });
      if (it.glass) put("glass", `${ART}glass${size}.webp`).catch(() => { /* clean panes, then */ });
      move("outside", TAKEOVER_MS);
      if (reduced) far = 1;
      el.dataset.ready = "1";
      sound.out(reduced ? 0.6 : OUT_MS / 1000, reduced);
    }).catch(done);
    put("empty", `${ART}empty.webp`).catch(() => { /* she stays */ });

    // ---------- FROM ONE PLACE TO ANOTHER ----------
    const move = (where: Station, delay = 0) => {
      phase = "moving";
      to = where;
      since = performance.now() + delay;
      farFrom = far;
    };
    const back = () => {
      if (phase === "load") { done(); return; }
      if (to === "hub") return;
      move("hub");
      drag = hold = null;
      delete el.dataset.pane;
      sound.home(reduced ? FADE_MS / 1000 : IN_MS / 1000, reduced);
      if (reduced) el.style.opacity = "0";
    };
    go.current = { back };

    // ---------- THE HAND ----------
    /** From the window to the glass, in hubs. */
    const glassAt = (x: number, y: number) =>
      look && ([(x - look.x) / look.hub, (y - look.y) / look.hub] as const);
    const paneAt = (x: number, y: number) => {
      const at = phase !== "load" && to === "outside" && glassAt(x, y);
      return !!at && !!frame && onPane(frame, at[0], at[1]);
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || to === "hub" || hold || drag) return;
      if (paneAt(e.clientX, e.clientY)) {
        hold = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, at: e.timeStamp, moved: false };
        const touch = e.pointerType !== "mouse";
        hand.r = Math.max(HAND, (touch ? HAND_PX.touch : HAND_PX.mouse) / look!.hub);
        // The breath of another place is not here.
        const [gx, gy] = glassAt(e.clientX, e.clientY)!;
        if (Math.hypot(gx - hand.x, gy - hand.y) > hand.r) clear = fog = 0;
      } else if (e.pointerType !== "mouse") {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: eye.tx, ty: eye.ty };
      }
    };
    let leaning = false;
    const onMove = (e: PointerEvent) => {
      if (hold) {
        if (e.pointerId !== hold.id) return;
        hold.x = e.clientX;
        hold.y = e.clientY;
        if (Math.hypot(hold.x - hold.x0, hold.y - hold.y0) > TAP_PX) hold.moved = true;
        return;
      }
      if (e.pointerType === "mouse") {
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
        mouse.seen = true;
        if (paneAt(e.clientX, e.clientY)) el.dataset.pane = "1";
        else delete el.dataset.pane;
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      eye.tx = drag.tx + e.clientX - drag.x;
      eye.ty = drag.ty + e.clientY - drag.y;
    };
    const onUp = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
      if (hold?.id !== e.pointerId) return;
      const knock = e.type === "pointerup" && !hold.moved && e.timeStamp - hold.at < TAP_MS;
      hold = null;
      if (knock) back();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") back(); };
    // A finger that rests is not a request for a menu.
    const onMenu = (e: Event) => { if (hold) e.preventDefault(); };

    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    el.addEventListener("contextmenu", onMenu);
    boxEl.addEventListener("click", back);

    // ---------- EVERY FRAME ----------
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (phase === "load" || !frame) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (phase === "moving") {
        const k = clamp((now - since) / (reduced ? FADE_MS : MOVE_MS[to]), 0, 1);
        if (!reduced) far = farFrom + (FAR[to] - farFrom) * ease(k);
        if (k === 1) phase = "here";
        if (k === 1 && to === "hub" && reduced) { done(); return; }
      }

      // The eye, never past the edge of what was rendered.
      const s = seat(frame, vw, vh);
      if (mouse.seen && !drag && !hold) {
        eye.tx = mouse.x > 0 ? mouse.x * s.minX : -mouse.x * s.maxX;
        // Only the outer part of the window looks away, the middle stays put.
        const my = Math.sign(mouse.y) * smooth(0.25, 1, Math.abs(mouse.y));
        eye.ty = my > 0 ? my * s.minY : -my * s.maxY;
      }
      eye.tx = clamp(eye.tx, s.minX, s.maxX);
      eye.ty = clamp(eye.ty, s.minY, s.maxY);
      const follow = 1 - Math.exp(-dt * (drag ? 22 : reduced ? 30 : 2.6));
      eye.x += (eye.tx - eye.x) * follow;
      eye.y += (eye.ty - eye.y) * follow;

      const r = pictureNow.current();
      const w0 = r.width || s.hub;
      const hub = w0 * Math.pow(s.hub / w0, far);
      const k = Math.abs(s.hub - w0) < 1 ? far : (hub - w0) / (s.hub - w0);
      const x0 = r.left + r.width / 2;
      const y0 = r.top + r.height / 2;
      look = {
        x: x0 + (s.x + eye.x - x0) * k,
        y: y0 + (s.y + eye.y - y0) * k,
        hub,
        reveal: Math.pow(clamp(far * 1.4, 0, 1), 0.6),
        empty: smooth(EMPTY_FROM, EMPTY_AT, far),
        hand,
        clear: smooth(0, 1, clear),
        fog: smooth(0, 1, fog),
      };

      // The hand, which may slide off the pane. It stays on its last place then.
      const at = hold && glassAt(hold.x, hold.y);
      if (at && onPane(frame, at[0], at[1])) [hand.x, hand.y] = at;
      clear = clamp(clear + (hold ? dt / CLEAR_S : -dt / COVER_S), 0, 1);
      fog = clamp(fog + (hold ? dt / FOG_S : -dt / FOG_GONE_S), 0, 1);
      // Not for a knock: that one is on its way back in.
      const lean = !!hold && (hold.moved || now - hold.at > TAP_MS);
      if (lean !== leaning && to === "outside") sound.lean(lean);
      leaning = lean;

      // Nothing moves out there, so most of the time there is nothing to do.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const key = [
        look.x, look.y, look.hub, look.reveal, look.empty, look.clear, look.fog, hand.x, hand.y, hand.r, vw, vh, dpr,
      ].map((v) => v.toFixed(3)).join();
      if (key !== drawn) {
        if (gl) gl.draw(look, frame, vw, vh, dpr);
        if (gl || drawPlain(flat.current, look, frame)) drawn = key;
        boxEl.style.transform = `translate(${(look.x - hub / 2).toFixed(1)}px, ${(look.y - (HUB_RATIO / 2) * hub).toFixed(1)}px)`;
        boxEl.style.width = `${hub.toFixed(1)}px`;
        boxEl.style.height = `${(HUB_RATIO * hub).toFixed(1)}px`;
      }
      // The last picture is the hub's own, and has been drawn.
      if (phase === "here" && to === "hub") done();
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (!document.hidden && !gone) raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); done(); };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      abort.abort();
      sound.stop();
      gl?.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("contextmenu", onMenu);
      boxEl.removeEventListener("click", back);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  return (
    <div ref={root} className={styles.snow}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} style={plain ? { display: "none" } : undefined} />
      {plain && (
        <div ref={flat} aria-hidden className={styles.flat}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="snow" src={`${ART}snow${plain.size}.webp`} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={plain.hub} alt="" style={place(plain.frame, [0, 0, PICTURE_W, PICTURE_H])} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="empty" src={`${ART}empty.webp`} alt="" style={place(plain.frame, EMPTY)} />
          {plain.frame.glass && (
            // eslint-disable-next-line @next/next/no-img-element
            <img data-l="glass" src={`${ART}glass${plain.size}.webp`} alt="" />
          )}
        </div>
      )}
      <button ref={box} type="button" tabIndex={-1} aria-label="Back into the room" className={styles.box} />
    </div>
  );
}

/** A box of the hub picture, as percentages of the wide one. */
function place(f: Frame, [l, t, r, b]: readonly [number, number, number, number]): CSSProperties {
  const pct = (n: number) => `${(n * 100).toFixed(4)}%`;
  return {
    left: pct((f.left - 0.5 + l / PICTURE_W) / f.w),
    top: pct((f.up - HUB_RATIO / 2 + t / PICTURE_W) / f.h),
    width: pct((r - l) / PICTURE_W / f.w),
    height: pct((b - t) / PICTURE_W / f.h),
  };
}

/** The same picture out of stacked images, for a browser without WebGL. */
function drawPlain(el: HTMLDivElement | null, look: Look, f: Frame) {
  if (!el) return false;
  el.style.width = `${f.w * look.hub}px`;
  el.style.height = `${f.h * look.hub}px`;
  el.style.transform = `translate(${look.x - f.left * look.hub}px, ${look.y - f.up * look.hub}px)`;
  el.style.setProperty("--reveal", String(look.reveal));
  el.style.setProperty("--empty", String(look.empty));
  el.style.setProperty("--clear", String(look.clear));
  el.style.setProperty("--hx", `${(look.hand.x + f.left) * look.hub}px`);
  el.style.setProperty("--hy", `${(look.hand.y + f.up) * look.hub}px`);
  el.style.setProperty("--hr", `${look.hand.r * look.hub}px`);
  return true;
}
